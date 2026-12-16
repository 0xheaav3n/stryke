import "server-only";
import { db } from "@/server/db";
import { matchEvent, type Candidate } from "../real/names";
import { dayListFeed, fetchFeed, statsFeed } from "./client";
import { parseMatchList, parseMatchStats } from "./wire";

/**
 * Statistiques de match (xG, tirs, possession…) depuis Flashscore, pour les matchs déjà en base.
 * Chaque appel fait au plus UNE requête externe :
 *  - soit la liste Flashscore d'un jour, pour retrouver les matchs de ce jour (mêmes équipes, coup d'envoi à moins de 3 h) ;
 *  - soit les statistiques d'un match retrouvé, enregistrées dans MatchStat (affichées sur la fiche du match, lues par le Lab).
 * Matchs concernés : en cours (toutes les 5 min) et terminés depuis moins de 7 jours (une fois, nouvel essai à 6 h
 * si Flashscore n'a encore rien publié). Flashscore ne couvre que ±7 jours dans sa liste du jour.
 */

const KEY = "flashscore";
const WINDOW_DAYS = 7;
const LIVE_STATS_MS = 5 * 60_000;
const RETRY_STATS_MS = 6 * 3600_000;
const DAY_LIVE_MS = 30 * 60_000;
const DAY_MS = 12 * 3600_000;

interface FsState {
  /** match en base → identifiant Flashscore (null : pas trouvé dans la liste du jour) */
  ids: Record<string, string | null>;
  /** jour UTC (AAAA-MM-JJ) → dernière lecture de la liste Flashscore */
  dayAt: Record<string, string>;
  /** match en base → dernière lecture de ses statistiques */
  statAt: Record<string, string>;
}

export interface FsStepResult {
  did: string;
  changed: boolean;
  error?: string;
}

const dayOf = (d: Date) => d.toISOString().slice(0, 10);
const ageMs = (iso: string | undefined, now: Date) => (iso ? now.getTime() - new Date(iso).getTime() : Infinity);

async function loadState(): Promise<FsState> {
  const row = await db.appState.findUnique({ where: { key: KEY } });
  const empty: FsState = { ids: {}, dayAt: {}, statAt: {} };
  if (!row) return empty;
  try {
    return { ...empty, ...(JSON.parse(row.value) as Partial<FsState>) };
  } catch {
    return empty;
  }
}

async function saveState(st: FsState) {
  const value = JSON.stringify(st);
  await db.appState.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}

/** Étape suivante, ou null s'il n'y a rien à faire. */
export async function flashscoreStatsStep(now = new Date()): Promise<FsStepResult | null> {
  const since = new Date(now.getTime() - WINDOW_DAYS * 86400_000);
  const matches = await db.match.findMany({
    where: { isDemo: false, status: { in: ["LIVE", "FINISHED"] }, kickoff: { gte: since, lte: now } },
    select: {
      id: true,
      kickoff: true,
      status: true,
      homeTeam: { select: { name: true, shortName: true } },
      awayTeam: { select: { name: true, shortName: true } },
      _count: { select: { stats: true } },
    },
    orderBy: { kickoff: "desc" },
    take: 300,
  });
  const st = await loadState();

  // oubli des matchs sortis de la fenêtre
  const known = new Set(matches.map((m) => m.id));
  for (const k of Object.keys(st.ids)) if (!known.has(k)) delete st.ids[k];
  for (const k of Object.keys(st.statAt)) if (!known.has(k)) delete st.statAt[k];
  for (const k of Object.keys(st.dayAt)) if (ageMs(st.dayAt[k], now) > (WINDOW_DAYS + 1) * 86400_000) delete st.dayAt[k];

  const live = (m: (typeof matches)[number]) => m.status === "LIVE";
  const wanted = matches.filter((m) =>
    live(m) ? ageMs(st.statAt[m.id], now) > LIVE_STATS_MS : m._count.stats === 0 && ageMs(st.statAt[m.id], now) > RETRY_STATS_MS,
  );
  // les matchs en cours d'abord, puis les plus récents
  wanted.sort((a, b) => Number(live(b)) - Number(live(a)) || b.kickoff.getTime() - a.kickoff.getTime());

  // 1. un match à retrouver dont la liste du jour n'a pas été lue récemment
  const toFind = wanted.find((m) => {
    const id = st.ids[m.id];
    if (id) return false;
    // jamais cherché : dès que possible (une lecture par minute au plus) ; pas trouvé : nouvel essai plus tard
    const wait = id === undefined ? 60_000 : live(m) ? DAY_LIVE_MS : DAY_MS;
    return ageMs(st.dayAt[dayOf(m.kickoff)], now) > wait;
  });
  if (toFind) {
    const date = dayOf(toFind.kickoff);
    const offset = Math.round((Date.parse(date) - Date.parse(dayOf(now))) / 86400_000);
    st.dayAt[date] = now.toISOString();
    try {
      const list = parseMatchList(await fetchFeed(dayListFeed(offset)));
      const sameDay = matches.filter((m) => dayOf(m.kickoff) === date);
      const candidates: Candidate[] = sameDay.map((m) => ({
        key: m.id,
        kickoff: m.kickoff,
        home: [m.homeTeam.name, m.homeTeam.shortName],
        away: [m.awayTeam.name, m.awayTeam.shortName],
      }));
      const found = new Map<string, string>();
      for (const f of list) {
        const key =
          matchEvent({ home: f.homeFull ?? f.home, away: f.awayFull ?? f.away, kickoff: f.kickoff }, candidates) ??
          matchEvent({ home: f.home, away: f.away, kickoff: f.kickoff }, candidates);
        if (key && !found.has(key)) found.set(key, f.id);
      }
      for (const m of sameDay) st.ids[m.id] = found.get(m.id) ?? null;
      await saveState(st);
      return { did: `jour:${date}:${found.size}/${sameDay.length}`, changed: false };
    } catch (e) {
      await saveState(st);
      return { did: `jour:${date}`, changed: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  // 2. les statistiques d'un match retrouvé
  const target = wanted.find((m) => st.ids[m.id]);
  if (!target) {
    await saveState(st);
    return null;
  }
  const fsId = st.ids[target.id]!;
  st.statAt[target.id] = now.toISOString();
  try {
    const stats = parseMatchStats(await fetchFeed(statsFeed(fsId)));
    if (stats.length) {
      await db.$transaction([
        db.matchStat.deleteMany({ where: { matchId: target.id } }),
        db.matchStat.createMany({ data: stats.map((s) => ({ matchId: target.id, key: s.key, label: s.label, home: s.home, away: s.away, unit: s.unit })) }),
      ]);
    }
    await saveState(st);
    return { did: `stats:${fsId}:${stats.length}`, changed: stats.length > 0 };
  } catch (e) {
    await saveState(st);
    return { did: `stats:${fsId}`, changed: false, error: e instanceof Error ? e.message : String(e) };
  }
}
