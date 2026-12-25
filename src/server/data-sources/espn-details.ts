import "server-only";
import { db } from "@/server/db";
import { ACTIVE_PROVIDER_ID } from "./registry";
import { followedMatchWhere } from "@/server/services/scope";
import { getJson } from "./real/http";
import { ESPN_BASE, type EspnScoreboard } from "./real/espn";
import { ESPN_SLUG, findEvent } from "./real/live-espn-core";
import { parseSummary, type EspnSummary } from "./real/espn-summary";

/**
 * Fiches détaillées des matchs terminés (ESPN, sans clé) : statistiques des équipes, de chaque joueur, compositions
 * et cartons. Sert aux séries (10 derniers matchs), aux face-à-face et aux profils des joueurs.
 * Chaque appel fait au plus UNE requête externe :
 *  - soit le tableau ESPN d'un jour d'une compétition, pour retrouver l'identifiant ESPN de ses matchs ;
 *  - soit la fiche d'un match retrouvé, enregistrée en base.
 * Les matchs les plus récents d'abord, sur toute la saison : les séries de la journée suivante se remplissent vite,
 * puis le reste de la saison (stats des joueurs, alimentées en continu).
 */

const KEY = "espn-details";
const WINDOW_DAYS = 150;
/** fiche publiée par ESPN un peu après le coup de sifflet final */
const AFTER_FULL_TIME_MS = 2.5 * 3600_000;
const RETRY_DAY_MS = 24 * 3600_000;
const RETRY_SUMMARY_MS = 6 * 3600_000;
const MAX_SUMMARY_TRIES = 3;

interface DetailsState {
  /** match en base → identifiant ESPN (null : absent du tableau du jour) */
  ids: Record<string, string | null>;
  /** « slug|AAAAMMJJ » → dernière lecture du tableau */
  dayAt: Record<string, string>;
  /** match → [dernier essai, nombre d'essais] de lecture de la fiche */
  tries: Record<string, [string, number]>;
}

export interface DetailsStepResult {
  did: string;
  changed: boolean;
  error?: string;
}

/** Début de la fenêtre : toute la saison (depuis le 1er juillet), et au moins les 150 derniers jours. */
export function windowStart(now: Date) {
  const y = now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  return new Date(Math.min(Date.UTC(y, 6, 1), now.getTime() - WINDOW_DAYS * 86400_000));
}

const ageMs = (iso: string | undefined, now: Date) => (iso ? now.getTime() - new Date(iso).getTime() : Infinity);
const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
const split = (a: string | null) => (a ? a.split("|").filter(Boolean) : []);
const codeOf = (ref: string) => ref.replace(/^fd-c-/, "");

async function loadState(): Promise<DetailsState> {
  const row = await db.appState.findUnique({ where: { key: KEY } });
  const empty: DetailsState = { ids: {}, dayAt: {}, tries: {} };
  if (!row) return empty;
  try {
    return { ...empty, ...(JSON.parse(row.value) as Partial<DetailsState>) };
  } catch {
    return empty;
  }
}

async function saveState(st: DetailsState) {
  const value = JSON.stringify(st);
  await db.appState.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}

/** Identifiant ESPN connu sans requête (match importé depuis ESPN). */
const directId = (sourceRef: string) => (sourceRef.startsWith("es-") ? sourceRef.slice(3) : null);

export async function espnDetailsStep(now = new Date(), competitionId?: string): Promise<DetailsStepResult | null> {
  const matches = await db.match.findMany({
    where: {
      source: ACTIVE_PROVIDER_ID,
      isDemo: false,
      ...followedMatchWhere(),
      ...(competitionId ? { competitionId } : {}),
      status: "FINISHED",
      detailsAt: null,
      kickoff: { gte: windowStart(now), lte: new Date(now.getTime() - AFTER_FULL_TIME_MS) },
    },
    select: {
      id: true,
      sourceRef: true,
      kickoff: true,
      homeTeamId: true,
      awayTeamId: true,
      competition: { select: { sourceRef: true } },
      homeTeam: { select: { name: true, aliases: true } },
      awayTeam: { select: { name: true, aliases: true } },
    },
    orderBy: { kickoff: "desc" },
    take: 400,
  });
  const st = await loadState();
  const known = new Set(matches.map((m) => m.id));
  // état partagé : on ne fait le ménage que sur un parcours complet
  if (!competitionId) {
    for (const k of Object.keys(st.ids)) if (!known.has(k)) delete st.ids[k];
    for (const k of Object.keys(st.tries)) if (!known.has(k)) delete st.tries[k];
  }
  for (const k of Object.keys(st.dayAt)) if (ageMs(st.dayAt[k], now) > (WINDOW_DAYS + 2) * 86400_000) delete st.dayAt[k];

  const slugOf = (m: (typeof matches)[number]) => ESPN_SLUG[codeOf(m.competition.sourceRef)] ?? null;
  const usable = matches.filter((m) => slugOf(m) && (st.tries[m.id]?.[1] ?? 0) < MAX_SUMMARY_TRIES);
  for (const m of usable) {
    const id = directId(m.sourceRef);
    if (id) st.ids[m.id] = id;
  }

  // 1. la fiche d'un match dont l'identifiant ESPN est connu
  const target = usable.find((m) => st.ids[m.id] && ageMs(st.tries[m.id]?.[0], now) > RETRY_SUMMARY_MS);
  if (target) {
    const espnId = st.ids[target.id]!;
    const slug = slugOf(target)!;
    st.tries[target.id] = [now.toISOString(), (st.tries[target.id]?.[1] ?? 0) + 1];
    try {
      const { data } = await getJson<EspnSummary>(`${ESPN_BASE}/site/v2/sports/soccer/${slug}/summary?event=${espnId}`, { source: "ESPN", noWait: true });
      const p = parseSummary(data);
      if (!p || !p.players.length) {
        await saveState(st);
        return { did: `fiche:${espnId}:vide`, changed: false };
      }
      const teamOf = (side: string) => (side === "HOME" ? target.homeTeamId : target.awayTeamId);
      const [statCount, lineupCount, cardCount] = await Promise.all([
        db.matchStat.count({ where: { matchId: target.id } }),
        db.lineupPlayer.count({ where: { matchId: target.id } }),
        db.matchEvent.count({ where: { matchId: target.id, type: { in: ["YELLOW", "RED"] } } }),
      ]);
      await db.$transaction([
        db.playerMatchStat.deleteMany({ where: { matchId: target.id } }),
        db.playerMatchStat.createMany({ data: p.players.map(({ side, ref, ...x }) => ({ ...x, playerRef: ref, matchId: target.id, side, teamId: teamOf(side) })) }),
        // statistiques d'équipe : celles de Flashscore (avec xG) sont gardées si elles existent déjà
        ...(statCount === 0 && p.stats.length ? [db.matchStat.createMany({ data: p.stats.map((s) => ({ ...s, matchId: target.id })) })] : []),
        ...(lineupCount === 0 && p.lineups.length ? [db.lineupPlayer.createMany({ data: p.lineups.map((l) => ({ ...l, matchId: target.id })) })] : []),
        ...(cardCount === 0 && p.cards.length ? [db.matchEvent.createMany({ data: p.cards.map((c) => ({ matchId: target.id, minute: c.minute, type: c.type, side: c.side, player: c.player })) })] : []),
        db.match.update({ where: { id: target.id }, data: { detailsAt: now, homeFormation: p.formations.home, awayFormation: p.formations.away } }),
        // couleurs officielles des clubs (en-tête de la fiche du match), plus justes que celles lues sur l'écusson
        ...(p.colors.home.length ? [db.team.update({ where: { id: target.homeTeamId }, data: { colors: p.colors.home.join(",") } })] : []),
        ...(p.colors.away.length ? [db.team.update({ where: { id: target.awayTeamId }, data: { colors: p.colors.away.join(",") } })] : []),
      ]);
      delete st.tries[target.id];
      delete st.ids[target.id];
      await saveState(st);
      return { did: `fiche:${espnId}:${p.players.length} joueurs`, changed: true };
    } catch (e) {
      await saveState(st);
      return { did: `fiche:${espnId}`, changed: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  // 2. le tableau d'un jour, pour retrouver l'identifiant ESPN de ses matchs
  const toFind = usable.find((m) => {
    if (st.ids[m.id]) return false;
    const wait = st.ids[m.id] === undefined ? 0 : RETRY_DAY_MS;
    return ageMs(st.dayAt[`${slugOf(m)}|${ymd(m.kickoff)}`], now) > wait;
  });
  if (!toFind) {
    await saveState(st);
    return null;
  }
  const slug = slugOf(toFind)!;
  const date = ymd(toFind.kickoff);
  st.dayAt[`${slug}|${date}`] = now.toISOString();
  try {
    const { data } = await getJson<EspnScoreboard>(`${ESPN_BASE}/site/v2/sports/soccer/${slug}/scoreboard?dates=${date}`, { source: "ESPN", noWait: true });
    const events = data.events ?? [];
    const sameDay = usable.filter((m) => slugOf(m) === slug && ymd(m.kickoff) === date && !st.ids[m.id]);
    let found = 0;
    for (const m of sameDay) {
      const ev = findEvent({ id: m.id, sourceRef: m.sourceRef, kickoff: m.kickoff, home: { name: m.homeTeam.name, aliases: split(m.homeTeam.aliases) }, away: { name: m.awayTeam.name, aliases: split(m.awayTeam.aliases) } }, events);
      st.ids[m.id] = ev?.id ?? null;
      if (ev) found++;
    }
    await saveState(st);
    return { did: `jour:${slug}:${date}:${found}/${sameDay.length}`, changed: false };
  } catch (e) {
    await saveState(st);
    return { did: `jour:${slug}:${date}`, changed: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Rattrapage à l'ouverture de l'onglet Joueurs : fiches des matchs d'une compétition, les plus récents d'abord,
 * une requête à la fois, dans un petit budget de temps. Renvoie le nombre de fiches enregistrées.
 */
export async function backfillDetails(competitionId: string, budgetMs = 5000): Promise<number> {
  const end = Date.now() + budgetMs;
  let saved = 0;
  while (Date.now() < end) {
    const r = await espnDetailsStep(new Date(), competitionId).catch(() => null);
    if (!r || r.error) break;
    if (r.changed) saved++;
  }
  return saved;
}
