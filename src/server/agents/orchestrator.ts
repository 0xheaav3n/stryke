import "server-only";
import { followedMatchWhere } from "@/server/services/scope";
import { db } from "@/server/db";
import { parisMinutes } from "@/lib/paris-time";
import { AGENTS, type AgentId } from "./definitions";
import { buildBrief, type BriefMatch, type RecentResult } from "./brief";
import { SCAN_PREFIX, pickMarket, scanAuthor, scanMatch, type ScanPost } from "./scan";
import { ANALYST_MODE, createAnalystRun } from "./analyst";
import { MAX_TABLE_MATCHES } from "./table-core";
import {
  VALUE_MIN_EV,
  buildCandidates,
  buildTicket,
  kellyStake,
  leagueBase,
  scoreModel,
  tallyVotes,
  teamRates,
  shotRates,
  blendShots,
  type ShotMatch,
  findPlayer,
  type Candidate,
  type CastVote,
  type MatchIn,
  type PastMatch,
  type PlayerIn,
  type TicketOption,
  type Tier,
  decisivePlayers,
  type DecisivePlayer,
} from "./quant-engine";
import { teamPlayerProps, type DetailedTeamGame } from "@/features/matches/player-props";
import {
  ChairNotesSchema,
  VoteTurnSchema,
  chairNotesJsonSchema,
  voteTurnJsonSchema,
  type ChairNotes,
  type Stance,
  type Verdict,
  type VoteTurn,
  VOTES,
} from "./types";
import {
  EngineError,
  EngineParseError,
  EngineQuotaExhaustedError,
  EngineRateLimitError,
} from "./engines/errors";
import { ruleTurn } from "./rule-votes";
import { activeEngine, activeEngineStatus } from "./engines";
import { crossLeagueFor } from "./cross-league-source";
import { isServerless } from "@/server/runtime";
import { LAB_TAG, invalidateTag } from "@/server/cache";
import { legPick } from "@/features/bankroll/combo";
import { plainChance, plainPick, plainText, plainValue } from "./plain";
import { flagUnverified, grounded } from "./guards";
import { summarize } from "@/features/bankroll/calc";
import { DEFAULT_INITIAL_CAPITAL } from "@/lib/config";
import { refreshExtendedForAnalysis, refreshOddsForAnalysis } from "@/server/data-sources/auto-refresh";
import type { z } from "zod";
import { attachNewsToDebate, markCited } from "@/server/news/agent-news";

/**
 * Lab v2 — analyse menée par des spécialistes, chacun dans son domaine, sur des chiffres calculés par l'application :
 *  1. l'application calcule, pour chaque sélection cotée, la probabilité du marché (cotes françaises, marge retirée),
 *     celle du modèle (Poisson attaque/défense, récence, saison, avantage du terrain, Dixon-Coles) et la probabilité retenue (75/25), puis l'espérance ;
 *  2. Data Scientist (fiabilité des chiffres), Scout (actualités), Quant (valeur) et Contrarian (risques) débattent
 *     à tour de rôle et votent POUR / CONTRE / VETO sur ces candidats ;
 *  3. l'application construit les trois options (prudent, équilibré, audacieux) à partir des chiffres ET des votes,
 *     avec une mise conseillée (quart de Kelly, 2 % max) ; le Chairman conclut et commente chaque option.
 * Le modèle de langage ne fixe jamais une probabilité ni une cote. Rien n'est enregistré dans la bankroll.
 */

export const DEBATE_SAFETY_MAX_ROUNDS = Number(
  process.env.DEBATE_SAFETY_MAX_ROUNDS ?? 30,
);
export const MAX_DEBATE_MATCHES = 8;
const TRANSCRIPT_WINDOW = 16;

const def = (id: AgentId) => AGENTS.find((a) => a.id === id)!;
const NAME: Record<string, string> = Object.fromEntries(
  AGENTS.map((a) => [a.id, a.name.toUpperCase()]),
);

/* ------------------------------------------------------------------ suivi des tâches */

const g = globalThis as unknown as { __farJobs?: Set<string> };
const jobs = (g.__farJobs ??= new Set<string>());
export const isDebateJobAlive = (id: string) => jobs.has(id);

/** La tâche d'un débat signale qu'elle est vivante toutes les 20 s ; au-delà de 2 min sans signal, elle est considérée arrêtée. */
const HEARTBEAT_MS = 20_000;
const STALE_MS = 2 * 60_000;

/**
 * Un débat « RUNNING » dont plus personne ne fait avancer les étapes est marqué interrompu.
 * En local : la tâche de fond a disparu (serveur redémarré). En ligne (serverless), les étapes sont avancées
 * par la page du débat : un débat abandonné n'est clos que lorsqu'un nouveau débat est demandé (`force`),
 * pour qu'on puisse le reprendre en rouvrant sa page.
 */
export async function reapOrphanDebates(force = false) {
  if (isServerless() && !force) return;
  const limit = new Date(Date.now() - STALE_MS);
  const stale = await db.debate.findMany({
    where: {
      status: "RUNNING",
      OR: [
        { heartbeatAt: { lt: limit } },
        { heartbeatAt: null, createdAt: { lt: limit } },
      ],
    },
    select: { id: true },
  });
  for (const d of stale) {
    if (!jobs.has(d.id))
      await failDebate(
        d.id,
        isServerless()
          ? "Débat interrompu : sa page a été fermée avant la conclusion."
          : "Débat interrompu (le serveur a été arrêté pendant le débat).",
        "ERROR",
      );
  }
}

/* ------------------------------------------------------------------ chargement des données */

async function recentResults(
  teamId: string,
  before: Date,
  source: string,
): Promise<RecentResult[]> {
  const rows = await db.match.findMany({
    where: {
      source,
      status: "FINISHED",
      kickoff: { lt: before },
      OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }],
    },
    include: { homeTeam: true, awayTeam: true },
    orderBy: { kickoff: "desc" },
    take: 5,
  });
  return rows.map((m) => {
    const home = m.homeTeamId === teamId;
    return {
      date: m.kickoff,
      opponent: home ? m.awayTeam.name : m.homeTeam.name,
      venue: home ? "dom." : "ext.",
      goalsFor: (home ? m.homeScore : m.awayScore) ?? 0,
      goalsAgainst: (home ? m.awayScore : m.homeScore) ?? 0,
    };
  });
}


const pct0 = (p: number) => `${Math.round(p * 100)} %`;
const signed = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1).replace(".", ",")} %`;

/** Libellé lisible d'un candidat : « C3 Bayern gagne @1,45 ». */
const candLabel = (c: Candidate) =>
  `${c.ref} ${legPick(c.matchLabel, c.market, c.selection)} (${c.matchRef}) @${c.odds.toFixed(2).replace(".", ",")}`;

/** Table des candidats transmise aux spécialistes : tous les chiffres viennent de l'application. */
function candidateTable(matches: MatchIn[], cands: Candidate[], now: Date) {
  const out: string[] = [
    "",
    "TABLE DES CANDIDATS (calculée par l'application ; tu ne modifies aucun chiffre et tu ne proposes rien d'autre) :",
    "p_marché = cotes moyennes des bookmakers agréés en France, marge retirée ; p_modèle = modèle de buts (Poisson) calculé sur les matchs en base et le bilan de la saison (récence, avantage du terrain de la ligue, Dixon-Coles) ; il reste souvent à 5-10 points du marché ; p_retenue = p_marché (le marché prédit mieux que tout mélange, banc d'essai sur 8 000 matchs) ; EV = espérance par euro misé à la meilleure cote. [VALEUR] = EV > 3 %, modèle dans le même sens et cote récente.",
  ];
  for (const m of matches) {
    const mine = cands.filter((c) => c.matchId === m.id);
    const fetched = m.odds.reduce<Date | null>((a, o) => (o.fetchedAt && (!a || o.fetchedAt < a) ? o.fetchedAt : a), null);
    const ageH = fetched ? Math.round((now.getTime() - fetched.getTime()) / 3600_000) : null;
    out.push(
      `[${m.ref}] ${m.label} · ${m.model ? `modèle : buts attendus ${m.model.lambdaHome.toFixed(2).replace(".", ",")} – ${m.model.lambdaAway.toFixed(2).replace(".", ",")} (données : ${m.model.sampleHome} et ${m.model.sampleAway} matchs)` : "modèle non calculable (trop peu de matchs en base) : p_retenue = p_marché"}${ageH !== null ? ` · cotes d'il y a ${ageH} h` : ""}`,
    );
    const top = (side: "home" | "away") =>
      (m.scorers ?? [])
        .filter((p) => p.side === side)
        .sort((a, b) => b.goals - a.goals)
        .slice(0, 3)
        .map((p) => `${p.name} ${p.goals} but${p.goals > 1 ? "s" : ""}`)
        .join(", ") || "inconnus";
    if (m.scorers?.length) out.push(`  Buteurs de la saison : ${m.home} : ${top("home")} ; ${m.away} : ${top("away")}.`);
    if (!mine.length) out.push("  aucun candidat (pas de cote exploitable).");
    for (const c of mine)
      out.push(
        `  ${c.ref} ${legPick(c.matchLabel, c.market, c.selection)} [${c.market} « ${c.selection} »] : cote ${c.odds.toFixed(2).replace(".", ",")} (${c.bookmaker})${c.winamax ? `, Winamax ${c.winamax.toFixed(2).replace(".", ",")}` : ""} ; p_marché ${pct0(c.pMarket)} ; p_modèle ${c.pModel === null ? "—" : `${pct0(c.pModel)} (écart ${c.pModel - c.pMarket >= 0 ? "+" : ""}${Math.round((c.pModel - c.pMarket) * 100)} pts)`} ; p_retenue ${pct0(c.pFinal)} ; EV ${signed(c.ev)}${c.value ? " [VALEUR]" : ""}${c.market === "Buteur" ? ` · p_marché marge comprise (cote de bookmakers britanniques)` : ""}${c.info ? ` · ${c.info}` : ""}`,
      );
  }
  return out.join("\n");
}

/** Cotes Betclic seules (prix Betclic, probabilité du marché toujours tirée de la moyenne des bookmakers). */
function betclicOnly<T extends { price: number; bookmaker: string; betclic: number | null }>(odds: T[]): T[] {
  return odds.filter((o) => o.betclic !== null).map((o) => ({ ...o, price: o.betclic!, bookmaker: "Betclic" }));
}

const TABLE_MATCH = { homeTeam: true, awayTeam: true, competition: true, odds: true } as const;

/**
 * Table de l'analyste : les matchs d'une analyse (debateId), ou une liste libre de matchs (scan du jour, sans IA).
 */
export async function loadTable(source: string | { ref: string; matchId: string }[], now: Date, opts: { betclic?: boolean } = {}) {
  const links =
    typeof source === "string"
      ? await db.debateMatch.findMany({ where: { debateId: source }, orderBy: { ref: "asc" }, include: { match: { include: TABLE_MATCH } } })
      : await db.match.findMany({ where: { id: { in: source.map((x) => x.matchId) } }, include: TABLE_MATCH }).then((rows) =>
          source.flatMap((x) => {
            const match = rows.find((r) => r.id === x.matchId);
            return match ? [{ ref: x.ref, match }] : [];
          }),
        );
  // historique des matchs terminés (un an) : ligues concernées et équipes du dossier, toutes compétitions
  const teamIds = links.flatMap((l) => [l.match.homeTeamId, l.match.awayTeamId]);
  const compIds = [...new Set(links.map((l) => l.match.competitionId))];
  const pastRows = await db.match.findMany({
    where: {
      status: "FINISHED",
      isDemo: false,
      kickoff: { gte: new Date(now.getTime() - 365 * 86400_000), lt: now },
      homeScore: { not: null },
      awayScore: { not: null },
      OR: [
        { competitionId: { in: compIds } },
        { homeTeamId: { in: teamIds } },
        { awayTeamId: { in: teamIds } },
      ],
    },
    select: { kickoff: true, homeTeamId: true, awayTeamId: true, homeScore: true, awayScore: true, competitionId: true, stats: { where: { key: "shots_on_target" }, select: { home: true, away: true } } },
  });
  // tirs cadrés des matchs détaillés : complètent la force des équipes (voir SHOT_WEIGHT)
  const shotsOf = (competitionId: string): ShotMatch[] =>
    pastRows.flatMap((r) => (r.competitionId === competitionId && r.stats[0] ? [{ date: r.kickoff, homeId: r.homeTeamId, awayId: r.awayTeamId, homeSot: r.stats[0].home, awaySot: r.stats[0].away }] : []));
  const past: (PastMatch & { competitionId: string })[] = pastRows.map((r) => ({
    date: r.kickoff,
    homeId: r.homeTeamId,
    awayId: r.awayTeamId,
    homeGoals: r.homeScore ?? 0,
    awayGoals: r.awayScore ?? 0,
    competitionId: r.competitionId,
  }));

  // buteurs de la saison (toutes compétitions suivies) : alimentent le marché « Buteur »
  const scorerLists = await db.appState.findMany({ where: { key: { startsWith: "scorers:" } } });
  const scorerRows = scorerLists.flatMap((r) => {
    try {
      return (JSON.parse(r.value) as { rows: { name: string; teamRef: string; goals: number; penalties: number }[] }).rows.map((x) => ({ ...x, comp: r.key.slice(8) }));
    } catch {
      return [];
    }
  });
  const playersOf = (teamRef: string, comp: string, side: "home" | "away", goalsFor: number | null): PlayerIn[] => {
    // la liste de la compétition du match d'abord ; à défaut, celle d'une autre compétition où l'équipe figure
    const own = scorerRows.filter((r) => r.teamRef === teamRef && r.comp === comp);
    const rows = own.length ? own : scorerRows.filter((r) => r.teamRef === teamRef);
    const total = Math.max(goalsFor ?? 0, rows.reduce((a, r) => a + r.goals, 0));
    return total > 0 ? rows.map((r) => ({ name: r.name, side, goals: r.goals, penalties: r.penalties, share: r.goals / total })) : [];
  };

  // derniers matchs détaillés d'une équipe (fiches ESPN) : présence et part des buts de chaque joueur
  const detailedGames = async (teamId: string): Promise<DetailedTeamGame[]> =>
    (
      await db.match.findMany({
        where: { status: "FINISHED", isDemo: false, detailsAt: { not: null }, kickoff: { lt: now }, homeScore: { not: null }, OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] },
        orderBy: { kickoff: "desc" },
        take: 10,
        select: { homeTeamId: true, homeScore: true, awayScore: true, playerStats: { where: { teamId }, select: { playerRef: true, name: true, position: true, starter: true, goals: true, assists: true, shotsOnTarget: true } } },
      })
    )
      .reverse()
      .map((g) => ({ teamGoals: (g.homeTeamId === teamId ? g.homeScore : g.awayScore) ?? 0, players: g.playerStats }));
  /**
   * Buteurs d'une équipe : classement de la saison complété par les fiches de match. Un joueur des fiches prend sa
   * chance de jouer (blessé, remplaçant) ; absent du classement, sa part des buts vient de ses derniers matchs.
   */
  const withRecentForm = (season: PlayerIn[], games: DetailedTeamGame[], side: "home" | "away", lambda: number | null): PlayerIn[] => {
    if (!games.length || !lambda) return season;
    const avg = games.reduce((a, g) => a + g.teamGoals, 0) / games.length;
    const recent = teamPlayerProps(games, lambda, avg, 40);
    const out = season.map((p) => {
      const r = recent.find((x) => findPlayer(x.name, [p]));
      return r ? { ...p, appear: r.appear } : p;
    });
    for (const r of recent) {
      if (out.some((p) => findPlayer(r.name, [p]))) continue;
      const goals = games.reduce((a, g) => a + (g.players.find((x) => x.playerRef === r.playerRef)?.goals ?? 0), 0);
      out.push({ name: r.name, side, goals, penalties: 0, share: r.goalShare, appear: r.appear, recentGames: r.played });
    }
    return out;
  };

  const brief: BriefMatch[] = [];
  const matchesIn: MatchIn[] = [];
  const scanPosts: ScanPost[] = [];
  const scanRef = new Map<string, string>();
  const history = async (teamId: string) =>
    (
      await db.match.findMany({
        where: { source: "real", status: "FINISHED", kickoff: { lt: now }, homeScore: { not: null }, awayScore: { not: null }, OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] },
        select: { kickoff: true, homeTeamId: true, awayTeamId: true, homeScore: true, awayScore: true },
        orderBy: { kickoff: "desc" },
        take: 20,
      })
    ).map((g) => ({ ...g, homeScore: g.homeScore!, awayScore: g.awayScore! }));
  for (const { ref, match: m } of links) {
    const [hs, as, league] = await Promise.all([
      db.standing.findUnique({
        where: { competitionId_teamId: { competitionId: m.competitionId, teamId: m.homeTeamId } },
      }),
      db.standing.findUnique({
        where: { competitionId_teamId: { competitionId: m.competitionId, teamId: m.awayTeamId } },
      }),
      db.standing.aggregate({
        where: { competitionId: m.competitionId },
        _sum: { goalsFor: true, played: true },
      }),
    ]);
    const gf = league._sum.goalsFor ?? 0;
    const pl = league._sum.played ?? 0;
    const label = `${m.homeTeam.name} – ${m.awayTeam.name}`;
    const base = leagueBase(past.filter((p) => p.competitionId === m.competitionId));
    const shots = shotsOf(m.competitionId);
    const hr = blendShots(teamRates(m.homeTeamId, past, base, now, hs), shotRates(m.homeTeamId, shots, now));
    const ar = blendShots(teamRates(m.awayTeamId, past, base, now, as), shotRates(m.awayTeamId, shots, now));
    // comparaison inter-championnats : pour une coupe, l'Europe ou deux clubs de ligues différentes, le modèle de la
    // ligue n'a pas de sens (forces rapportées à des championnats différents) : le modèle CLSI le remplace
    const cross = await crossLeagueFor(m, past, now).catch(() => null);
    const leagueModel = hr.n >= 3 && ar.n >= 3 ? scoreModel(hr, ar, base) : null;
    const model = cross && (cross.crossLeague || cross.ctx.neutral) && cross.unc.confidence !== "insuffisante" ? cross.model : leagueModel;
    matchesIn.push({
      ref,
      id: m.id,
      label,
      home: m.homeTeam.name,
      away: m.awayTeam.name,
      competition: m.competition.name,
      kickoff: m.kickoff,
      odds: m.status === "SCHEDULED" && m.kickoff.getTime() > now.getTime() + 5 * 60_000 ? (opts.betclic ? betclicOnly(m.odds) : m.odds) : [],
      model,
      cross,
      scorers: [
        ...withRecentForm(playersOf(m.homeTeam.sourceRef, m.competition.sourceRef.replace(/^fd-c-/, ""), "home", hs?.goalsFor ?? null), await detailedGames(m.homeTeamId), "home", model?.lambdaHome ?? null),
        ...withRecentForm(playersOf(m.awayTeam.sourceRef, m.competition.sourceRef.replace(/^fd-c-/, ""), "away", as?.goalsFor ?? null), await detailedGames(m.awayTeamId), "away", model?.lambdaAway ?? null),
      ],
    });
    // scan : la tendance domicile / extérieur qui ressort, et l'avis statistique qui en découle
    const sc = scanMatch({
      matchId: m.id,
      home: { id: m.homeTeamId, name: m.homeTeam.name },
      away: { id: m.awayTeamId, name: m.awayTeam.name },
      homeGames: await history(m.homeTeamId),
      awayGames: await history(m.awayTeamId),
      odds: m.odds.map((o) => ({ market: o.market, selection: o.selection, price: o.price, bookmaker: o.bookmaker, avgPrice: o.avgPrice })),
    });
    scanRef.set(m.id, `${ref} ${label}`);
    // billet Betclic : la cote affichée sur la fiche est celle de Betclic (absente si Betclic ne propose pas ce pari)
    if (sc && opts.betclic) {
      const mk = pickMarket(sc.pick.kind);
      const q = mk ? m.odds.find((o) => o.market === mk.market && o.selection === mk.selection && o.betclic !== null) : undefined;
      sc.pick = { ...sc.pick, odds: q?.betclic ?? null, bookmaker: q ? "Betclic" : null };
    }
    if (sc)
      scanPosts.push({
        matchId: m.id,
        competition: m.competition.name,
        kickoff: m.kickoff.toISOString(),
        home: { name: m.homeTeam.name, shortName: m.homeTeam.shortName, crest: m.homeTeam.crestUrl },
        away: { name: m.awayTeam.name, shortName: m.awayTeam.shortName, crest: m.awayTeam.crestUrl },
        headline: sc.headline,
        lines: sc.lines,
        pick: sc.pick,
        candidate: null,
      });
    brief.push({
      ref,
      competition: m.competition.name,
      kickoff: m.kickoff,
      home: m.homeTeam.name,
      away: m.awayTeam.name,
      isDemo: m.isDemo,
      homeStanding: hs,
      awayStanding: as,
      leagueGoalsPerTeamGame: pl > 0 ? gf / pl : null,
      homeRecent: await recentResults(m.homeTeamId, now, m.source),
      awayRecent: await recentResults(m.awayTeamId, now, m.source),
      odds: m.odds,
      oddsFetchedAt: m.oddsFetchedAt,
    });
  }
  // calibrage de la semaine (historique + pronos réels réglés) : corrige le modèle de buts, trop sûr de lui
  const cal = await import("@/server/services/calibration").then((m) => m.getCalibration(now)).catch(() => null);
  const curves = cal ? { market: cal.market, model: cal.model } : undefined;
  const candidates = buildCandidates(matchesIn, now, curves);
  for (const p of scanPosts) {
    const mk = pickMarket(p.pick.kind);
    p.candidate = (mk && candidates.find((c) => c.matchId === p.matchId && c.market === mk.market && c.selection === mk.selection)?.ref) ?? null;
  }
  const scans = [...scanRef.entries()].map(([id, name]) => {
    const p = scanPosts.find((x) => x.matchId === id);
    return p
      ? `  ${name} : ${p.headline.context}, ${p.headline.value} ${p.headline.label} ; ${p.lines.join(" ; ")}. Avis du consultant : ${p.pick.label} (${Math.round(p.pick.p * 100)} % selon les stats${p.pick.pMarket !== null ? `, ${Math.round(p.pick.pMarket * 100)} % selon les bookmakers` : ""}${p.pick.contrarian ? ", à contre-courant des bookmakers" : ""})${p.candidate ? ` = candidat ${p.candidate}` : " (pari non coté chez nos bookmakers)"}.`
      : `  ${name} : aucune tendance nette à domicile / à l'extérieur, pas d'avis.`;
  });
  const watch = decisivePlayers(matchesIn, candidates);
  return {
    candidates,
    curves,
    watch,
    scanPosts,
    matchesIn,
    brief:
      buildBrief(brief, now, { withOdds: false }) +
      "\n" +
      candidateTable(matchesIn, candidates, now) +
      `\nANALYSES DES CONSULTANTS (fiches postées en début de discussion ; 7 derniers matchs à domicile de l'équipe qui reçoit, 7 derniers déplacements du visiteur) :\n${scans.join("\n")}` +
      (watch.length
        ? `\nJoueurs décisifs sans cote buteur publiée (information, pas un pari) : ${watch.map((w) => `${w.name} (${w.team}, ${w.matchLabel}) ${w.goals} buts, environ ${Math.round(w.p * 100)} % de marquer selon le modèle`).join(" ; ")}.`
        : ""),
  };
}

/* ------------------------------------------------------------------ démarrage */

export async function startDebate(
  matchIds: string[],
  version?: { parentDebateId: string; changeNote: string },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const ids = [...new Set(matchIds)].slice(0, MAX_DEBATE_MATCHES);
  if (!ids.length) return { ok: false, error: "Choisissez au moins un match." };
  const status = await activeEngineStatus();
  if (!status.ready) return { ok: false, error: status.detail };
  const engine = activeEngine();
  await reapOrphanDebates(true);
  if (await db.debate.findFirst({ where: { status: "RUNNING" } }))
    return {
      ok: false,
      error:
        "Un débat est déjà en cours : attendez sa conclusion ou arrêtez-le.",
    };

  const now = new Date();
  const matches = await db.match.findMany({
    where: { id: { in: ids } },
    include: { homeTeam: true, awayTeam: true, odds: { select: { id: true } } },
  });
  const usable = ids
    .map((id) => matches.find((m) => m.id === id))
    .filter((m) => m && m.status === "SCHEDULED" && m.kickoff > now);
  if (usable.length !== ids.length)
    return {
      ok: false,
      error: "Un des matchs choisis n'est plus à venir. Rechargez la liste.",
    };
  // Sans cotes réelles, le débat reste une analyse : le contrôle de l'application refusera toute proposition.

  const label = (m: (typeof matches)[number]) =>
    `${m.homeTeam.name} – ${m.awayTeam.name}`;
  const title =
    usable.length === 1
      ? label(usable[0]!)
      : `Analyse · ${usable.length} matchs (${usable.map((m) => m!.homeTeam.shortName).join(", ")})`;
  const debate = await db.debate.create({
    data: {
      title,
      matchId: usable.length === 1 ? usable[0]!.id : null,
      mode: engine.id,
      model: engine.model,
      status: "RUNNING",
      heartbeatAt: new Date(),
      matchLinks: {
        create: usable.map((m, i) => ({ matchId: m!.id, ref: `M${i + 1}` })),
      },
      parentDebateId: version?.parentDebateId ?? null,
      changeNote: version?.changeNote ?? null,
    },
  });
  // En ligne (serverless), aucune tâche de fond ne survit à la requête : la page du débat fait avancer les étapes.
  if (!isServerless()) {
    jobs.add(debate.id);
    void runDebateJob(debate.id).finally(() => jobs.delete(debate.id));
  }
  return { ok: true, id: debate.id };
}

export type DailyScope = "today" | "tomorrow" | "48h" | "week";

/** Bornes UTC d'un jour de Paris décalé de `offset` jours. */
export function parisDayBounds(now: Date, offset: number) {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(now.getTime() + offset * 86400_000));
  const noon = new Date(`${day}T12:00:00Z`);
  const local = new Date(
    noon.toLocaleString("en-US", { timeZone: "Europe/Paris" }),
  );
  const start = new Date(
    new Date(`${day}T00:00:00Z`).getTime() - (local.getTime() - noon.getTime()),
  );
  return { start, end: new Date(start.getTime() + 86400_000), day };
}

/**
 * Analyse du jour : l'application prend TOUS les matchs à venir de la période (compétitions suivies, avec ou sans
 * cote) et crée l'analyse ; la table des consultants la réalise par lots (runAnalyst).
 */
export async function startDailyAnalysis(
  scope: DailyScope,
  reason: string | null = null,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const now = new Date();
  const soon = new Date(now.getTime() + 10 * 60_000);
  const { start, end } =
    scope === "tomorrow"
      ? parisDayBounds(now, 1)
      : scope === "48h"
        ? { start: soon, end: new Date(now.getTime() + 48 * 3600_000) }
        : scope === "week"
          ? { start: soon, end: new Date(now.getTime() + 7 * 86400_000) }
          : { start: soon, end: parisDayBounds(now, 0).end };
  const pick = async (from: Date, to: Date) => {
    const rows = await db.match.findMany({
      where: {
        status: "SCHEDULED",
        ...followedMatchWhere(),
        kickoff: { gte: from < soon ? soon : from, lt: to },
      },
      orderBy: { kickoff: "asc" },
      take: MAX_TABLE_MATCHES,
      include: { homeTeam: { select: { name: true } }, awayTeam: { select: { name: true } } },
    });
    // tous les matchs, sans rien écarter (même sans cote : la table le dit)
    return rows;
  };
  let matches = await pick(start, end);
  // soirée finie : on passe aux matchs de demain plutôt que de ne rien proposer
  if (scope === "today" && !matches.length) matches = await pick(parisDayBounds(now, 1).start, parisDayBounds(now, 1).end);
  if (scope !== "tomorrow" && !matches.length) matches = await pick(soon, new Date(now.getTime() + 7 * 86400_000));
  if (!matches.length)
    return {
      ok: false,
      error:
        "Aucun match à venir dans les compétitions suivies pour le moment.",
    };
  if (await db.debate.findFirst({ where: { status: "RUNNING" } })) return { ok: false, error: "Une analyse est déjà en cours." };
  const status = await activeEngineStatus();
  if (!status.ready) return { ok: false, error: status.detail };
  const day = matches[0]!.kickoff.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });
  // une seule analyse de référence par jour : la relance remplace la précédente, qui est archivée avec la raison
  const prevId = scope === "today" ? await dailyDebateId() : null;
  const prev = prevId ? await db.debate.findUnique({ where: { id: prevId }, select: { id: true, status: true, mode: true } }) : null;
  const parent = prev && prev.status === "CLOSED" && prev.mode === ANALYST_MODE ? prev.id : null;
  const id = await createAnalystRun(
    matches.map((m) => m.id),
    `Billet du ${day} · ${matches.length} match${matches.length > 1 ? "s" : ""}`,
    { kind: "daily", parentDebateId: parent, changeNote: parent ? (reason?.trim() || "Relancée à la demande") : null },
  );
  // relance manuelle de la journée : elle devient l'analyse du jour affichée
  if (scope === "today") {
    const value = JSON.stringify({ day: parisDayBounds(now, 0).day, debateId: id, triedAt: now.toISOString(), auto: false });
    await db.appState.upsert({ where: { key: DAILY_KEY }, create: { key: DAILY_KEY, value }, update: { value } });
  }
  return { ok: true, id };
}

const DAILY_KEY = "lab-daily";

/** Le billet du jour se prépare à partir de 10 h 30 (heure de Paris) et se dévoile à 12 h. */
export const DAILY_PREP_MIN = 10 * 60 + 30;
export const DAILY_RELEASE_MIN = 12 * 60;
export { parisMinutes };

/**
 * « Analyser un match » : l'analyste étudie un seul match, avec éventuellement l'idée de pari de l'utilisateur.
 * Une nouvelle analyse du même match le même jour remplace la précédente (archivée, raison indiquée).
 */
export async function startMatchAnalysis(
  matchId: string,
  idea: { market: string; selection: string } | null,
  reason: string | null = null,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const now = new Date();
  const m = await db.match.findUnique({ where: { id: matchId }, include: { homeTeam: { select: { name: true } }, awayTeam: { select: { name: true } } } });
  if (!m) return { ok: false, error: "Match introuvable." };
  if (m.status !== "SCHEDULED" || m.kickoff.getTime() <= now.getTime()) return { ok: false, error: "Ce match n'est plus à venir." };
  if (await db.debate.findFirst({ where: { status: "RUNNING" } })) return { ok: false, error: "Une analyse est déjà en cours." };
  const status = await activeEngineStatus();
  if (!status.ready) return { ok: false, error: status.detail };
  const { start } = parisDayBounds(now, 0);
  const prev = await db.debate.findFirst({
    where: { mode: ANALYST_MODE, status: "CLOSED", matchId, createdAt: { gte: start }, versions: { none: {} } },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  const id = await createAnalystRun([m.id], `${m.homeTeam.name} – ${m.awayTeam.name}`, {
    kind: "match",
    idea,
    parentDebateId: prev?.id ?? null,
    changeNote: prev ? (reason?.trim() || (idea ? "Nouvelle idée de pari" : "Relancée à la demande")) : null,
  });
  return { ok: true, id };
}

/**
 * Pronostic du jour automatique : lancé une fois par jour (heure de Paris) à l'ouverture du Lab, sur tous les
 * matchs du jour qui ont des cotes. Sans match coté, nouvel essai au plus toutes les heures.
 */
export async function ensureDailyAnalysis(): Promise<{ started: string | null; reason: string | null }> {
  const now = new Date();
  const day = parisDayBounds(now, 0).day;
  const row = await db.appState.findUnique({ where: { key: DAILY_KEY } });
  let cur: { day: string; debateId: string | null; triedAt: string } | null = null;
  try {
    cur = row ? JSON.parse(row.value) : null;
  } catch {
    cur = null;
  }
  if (cur?.day === day) {
    const recent = now.getTime() - new Date(cur.triedAt).getTime() < (cur.debateId ? 20 * 60_000 : 3600_000);
    // analyse du jour réussie ou en cours : rien à faire ; échouée (quota, erreur) : nouvel essai après 20 min
    const prev = cur.debateId ? await db.debate.findUnique({ where: { id: cur.debateId }, select: { status: true, mode: true, state: true } }) : null;
    // une analyse d'une ancienne version (discussion à plusieurs agents, verdict JOUER/PASSER) ne compte pas :
    // la table refait la journée
    const legacy = prev && (prev.mode !== ANALYST_MODE || !isTableState(prev.state));
    if (!legacy && (recent || (prev && prev.status !== "ERROR" && prev.status !== "CANCELLED"))) return { started: null, reason: null };
  }
  // avant 10 h 30, on attend : le billet doit partir de cotes fraîches et se dévoiler à midi
  if (parisMinutes(now) < DAILY_PREP_MIN) return { started: null, reason: null };
  if (await db.debate.findFirst({ where: { status: "RUNNING" } })) return { started: null, reason: "Une analyse est déjà en cours." };
  const status = await activeEngineStatus();
  if (!status.ready) return { started: null, reason: status.detail };
  // verrou : une seule instance lance le pronostic du jour
  const value = JSON.stringify({ day, debateId: null, triedAt: now.toISOString() });
  if (row) {
    const got = await db.appState.updateMany({ where: { key: DAILY_KEY, value: row.value }, data: { value } });
    if (!got.count) return { started: null, reason: null };
  } else {
    try {
      await db.appState.create({ data: { key: DAILY_KEY, value } });
    } catch {
      return { started: null, reason: null };
    }
  }
  const res = await startDailyAnalysis("today");
  if (!res.ok) return { started: null, reason: res.error };
  await db.appState.update({ where: { key: DAILY_KEY }, data: { value: JSON.stringify({ day, debateId: res.id, triedAt: now.toISOString(), auto: true }) } });
  return { started: res.id, reason: null };
}

/** État d'une analyse de la table (v3), la seule version actuelle. */
function isTableState(state: string | null) {
  try {
    return (JSON.parse(state ?? "{}") as { v?: number }).v === 3;
  } catch {
    return false;
  }
}

/** Identifiant du pronostic du jour (heure de Paris), s'il a été lancé. */
export async function dailyDebateId(): Promise<string | null> {
  return (await dailyInfo()).debateId;
}

/**
 * Pronostic du jour : son identifiant et s'il reste caché jusqu'à midi (préparé automatiquement le matin ;
 * une relance à la demande se montre tout de suite).
 */
export async function dailyInfo(now = new Date()): Promise<{ debateId: string | null; held: boolean }> {
  const row = await db.appState.findUnique({ where: { key: DAILY_KEY } });
  try {
    const v = row ? (JSON.parse(row.value) as { day: string; debateId: string | null; auto?: boolean }) : null;
    if (v?.day !== parisDayBounds(now, 0).day) return { debateId: null, held: parisMinutes(now) < DAILY_RELEASE_MIN };
    return { debateId: v.debateId, held: v.auto !== false && parisMinutes(now) < DAILY_RELEASE_MIN };
  } catch {
    return { debateId: null, held: false };
  }
}

export async function cancelDebate(id: string) {
  const d = await db.debate.findUnique({
    where: { id },
    select: { status: true },
  });
  if (d?.status !== "RUNNING") return;
  // la tâche s'arrête avant l'intervention suivante ; si elle n'existe plus, on clôt directement
  await db.debate.update({ where: { id }, data: { status: "CANCELLED" } });
  if (!jobs.has(id))
    await failDebate(id, "Débat arrêté par l'utilisateur.", "CANCELLED");
}

async function failDebate(
  id: string,
  error: string,
  status: "ERROR" | "CANCELLED",
) {
  await db.suggestion.updateMany({
    where: { debateId: id, status: "DRAFT" },
    data: { status: "REJECTED" },
  });
  await db.debate.update({
    where: { id },
    data: {
      status,
      error,
      thinkingAgentId: null,
      finishedAt: new Date(),
      state: null,
      lockedUntil: null,
    },
  });
}


/* ------------------------------------------------------------------ état sauvegardé entre deux étapes */

class Cancelled extends Error {}
/** Le budget de temps de l'étape est épuisé : l'étape est rejouée telle quelle à l'appel suivant. */
class StepDeadline extends Error {}

interface Said {
  id: string;
  agentId: AgentId;
  round: number;
  content: string;
}

type VoteKind = (typeof VOTES)[number];

type Task =
  | {
      kind: "turn";
      agentId: AgentId;
      stance: Stance;
      mission: string;
      defaultReply: AgentId | null;
      votes: VoteKind[];
    }
  | { kind: "ticket" };

interface NewsRef {
  ref: string;
  source: string;
  publishedAt: string | null;
  level: string;
}

/**
 * Tout ce qu'il faut pour reprendre l'analyse à l'étape suivante. Enregistré (JSON) dans Debate.state
 * uniquement quand une étape réussit : une étape interrompue (quota, délai) est rejouée à l'identique.
 */
interface DebateState {
  v: 2;
  brief: string;
  news: NewsRef[];
  round: number;
  queue: Task[];
  candidates: Candidate[];
  votes: CastVote[];
  said: Said[];
  oddsNote: string;
  skippedTurns: number;
  failStreak: number;
  /** interventions jouées par les règles de l'application faute d'IA disponible */
  ruleTurns?: number;
  /** joueurs décisifs des matchs sans cote buteur publiée */
  watch?: DecisivePlayer[];
  /** candidats C# qui correspondent aux avis des fiches des consultants */
  fiches?: string[];
}

const fmt = (n: number) => n.toFixed(2).replace(".", ",");
const clip = (s: string, n: number) =>
  s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s;

/** Sources d'actualité réellement citées, ajoutées par l'application (source, date, niveau, lien). */
async function citedSourcesNote(debateId: string, items: NewsRef[]) {
  const cited = new Set(
    (
      await db.newsAgentAnalysis.findMany({
        where: { debateId, cited: true },
        select: { ref: true },
      })
    ).map((r) => r.ref),
  );
  const list = items.filter((n) => cited.has(n.ref));
  if (!items.length) return "";
  if (!list.length) return "";
  const fmtDate = (d: string | null) =>
    d
      ? new Date(d).toLocaleDateString("fr-FR", {
          timeZone: "Europe/Paris",
          day: "2-digit",
          month: "2-digit",
        })
      : "non daté";
  const cites = [...new Set(list.map((n) => `${n.source.split(" · ")[0]} (${fmtDate(n.publishedAt)}${n.level === "D" ? ", rumeur" : ""})`))];
  return `\nActus citées : ${cites.join(", ")}.`;
}


/**
 * Déroulé : quatre spécialistes, chacun dans son domaine, débattent et votent sur la table des candidats ;
 * chacun voit les interventions précédentes et peut y répondre. Puis l'application construit le ticket et le Chairman conclut.
 */
/** Rappel commun : la discussion part des fiches postées par les consultants. */
const FICHES =
  "Les fiches d'analyse des consultants (bloc ANALYSES DES CONSULTANTS) viennent d'être postées : commence par réagir à celles qui touchent ton domaine, en citant leurs chiffres (confirme, nuance ou conteste), et vote sur les candidats C# qui leur correspondent. ";

function dailyPlan(): Task[] {
  return withFiches([
    {
      kind: "turn",
      agentId: "DATA_SCIENTIST",
      stance: "OPENING",
      defaultReply: null,
      votes: ["POUR", "CONTRE"],
      mission:
        "Ton domaine : la fiabilité des chiffres. Lis l'écart modèle-marché indiqué pour chaque candidat : moins de 5 points = chiffres concordants (POUR possible) ; plus de 8 points = le modèle diverge du marché, c'est un doute, pas une preuve de valeur. Tiens compte du nombre de matchs du modèle, de la forme et du classement. Pour un buteur, regarde ses buts de la saison, sa part des buts de l'équipe et la part de penalties. Vote POUR sur les candidats aux chiffres solides, CONTRE sur ceux dont les chiffres sont douteux (4 à 8 votes). Ne parle ni d'actualité ni de cote.",
    },
    {
      kind: "turn",
      agentId: "SCOUT",
      stance: "OPENING",
      defaultReply: "DATA_SCIENTIST",
      votes: ["POUR", "CONTRE", "VETO"],
      mission:
        "Ton domaine : le terrain. Confronte les candidats aux ACTUALITÉS (absences, rotation, enjeu, calendrier) et à la forme récente. VETO uniquement si une actualité N# de niveau A, B ou C contredit directement la sélection : cite N# et la source dans la raison. Pour un pari buteur, ton avis compte d'abord : joueur blessé, suspendu, ménagé ou incertain selon une actualité = VETO (avec N#). Sans actualité pertinente, dis-le en une ligne et vote seulement POUR/CONTRE sur la forme (3 à 6 votes).",
    },
    {
      kind: "turn",
      agentId: "QUANT",
      stance: "PROPOSAL",
      defaultReply: "SCOUT",
      votes: ["POUR", "CONTRE"],
      mission:
        "Ton domaine : la valeur. En tenant compte de l'avis du Data Scientist et du Scout, pense comme un menu complet de bookmaker : 1N2, double chance, les deux équipes marquent, nombre de buts, buteur. Pour chaque match, choisis le pari qui traduit le mieux le scénario attendu (ex. favori fragile = double chance ; deux attaques prolifiques = les deux équipes marquent ; avant-centre en forme = buteur). Vote POUR sur 3 à 6 candidats que tu jouerais (rentabilité la moins négative ou positive, cote juste, un mélange de paris sûrs et payants, au moins un buteur s'il y en a un solide) et CONTRE sur les pièges (cote trop basse pour le risque, grosse marge).",
    },
    {
      kind: "turn",
      agentId: "CONTRARIAN",
      stance: "OBJECTION",
      defaultReply: "QUANT",
      votes: ["POUR", "CONTRE", "ANNULER", "REEVALUER"],
      mission:
        "Ton domaine : remettre en question, preuves à l'appui. Pour chaque candidat soutenu jusqu'ici (surtout ceux du Quant), cherche dans le dossier le fait qui le fragilise : forme récente (résultats listés), classement, buts marqués ou encaissés, buteur qui dépend des penalties, joueur blessé ou incertain (actualité N#), écart modèle-marché important, cote ancienne, combiné qui cumule la marge. Puis choisis une action : REEVALUER si le scénario tient mais qu'un autre pari du MÊME match le couvre mieux (donne sa référence C# dans « alternative » : double chance au lieu d'une victoire, moins de buts, autre buteur…) ; ANNULER si un fait rend le pari injouable ; CONTRE si le doute est sérieux sans être décisif ; POUR si le pari résiste. Pour ANNULER et REEVALUER, « evidence » cite le fait exact du dossier (chiffre tel qu'il apparaît ou référence N#) : sans preuve vérifiable, l'application compte un simple CONTRE. Pas de contradiction gratuite : chaque objection repose sur une donnée. Obligatoire : au moins 2 objections étayées (REEVALUER, ANNULER, ou CONTRE avec un chiffre du dossier dans la raison) sur les paris les plus soutenus ; ne recopie jamais l'argument d'un autre spécialiste, et ne vote POUR qu'après avoir cherché la faille. Dès qu'un pari soutenu a, dans la table, une alternative plus sûre sur le même match (double chance, moins/plus de buts, autre buteur), propose au moins une REEVALUER vers elle, avec en preuve le chiffre du dossier qui justifie le changement (ex. « 3 nuls sur les 5 derniers », « 1,13 encaissé par match »).",
    },
    { kind: "ticket" },
  ]);
}

function withFiches(tasks: Task[]): Task[] {
  return tasks.map((t) => (t.kind === "turn" ? { ...t, mission: FICHES + t.mission } : t));
}

/** Étape 0 : cotes rafraîchies si besoin, puis dossier (données, modèle, candidats, actualités, version précédente). */
async function initState(debateId: string): Promise<DebateState> {
  const links = await db.debateMatch.findMany({
    where: { debateId },
    select: { match: { select: { competition: { select: { sourceRef: true } } } } },
  });
  const odds = await refreshOddsForAnalysis(
    links.map((l) => l.match.competition.sourceRef),
    new Date(),
  ).catch((e) => `Cotes non rafraîchies : ${e instanceof Error ? e.message : e}.`);
  const ext = await refreshExtendedForAnalysis(
    (await db.debateMatch.findMany({ where: { debateId }, select: { matchId: true } })).map((l) => l.matchId),
  ).catch(() => "");
  const now = new Date();
  const { brief: factual, candidates, watch, scanPosts } = await loadTable(debateId, now);
  await postScans(debateId, scanPosts, candidates.length);
  const news = await attachNewsToDebate(
    debateId,
    (await db.debateMatch.findMany({ where: { debateId }, select: { ref: true, matchId: true } })),
    now,
  );
  const self = await db.debate.findUnique({
    where: { id: debateId },
    select: {
      changeNote: true,
      parent: { select: { createdAt: true, verdict: true, summary: true } },
    },
  });
  const versionText = self?.parent
    ? [
        "",
        `VERSION PRÉCÉDENTE DE CETTE ANALYSE (${self.parent.createdAt.toLocaleString("fr-FR", { timeZone: "Europe/Paris" })}) : verdict ${self.parent.verdict ?? "?"}. Synthèse : ${clip(self.parent.summary ?? "", 400)}`,
        `CE QUI A CHANGÉ DEPUIS (relevé par l'application) : ${self.changeNote ?? "non précisé"}`,
        "Explique explicitement ce que ces nouvelles informations changent, ou ne changent pas, par rapport à la version précédente.",
      ].join("\n")
    : "";
  return {
    v: 2,
    brief: factual + "\n" + news.text + versionText,
    news: news.items.map((n) => ({
      ref: n.ref,
      source: n.source,
      publishedAt: n.publishedAt ? n.publishedAt.toISOString() : null,
      level: n.level,
    })),
    round: 1,
    queue: dailyPlan(),
    candidates,
    votes: [],
    said: [],
    oddsNote: [odds, ext].filter(Boolean).join(" "),
    watch,
    fiches: scanPosts.map((p) => p.candidate).filter((c): c is string => !!c),
    skippedTurns: 0,
    failStreak: 0,
  };
}

/**
 * Ouverture de la discussion : le Chairman annonce le programme, puis chaque consultant poste ses fiches d'analyse
 * (une par match où les chiffres dégagent une tendance). Rejouable sans doublon si la préparation est relancée.
 */
async function postScans(debateId: string, posts: ScanPost[], candidates: number) {
  await db.debateMessage.deleteMany({ where: { debateId, round: 0 } });
  const n = await db.debateMatch.count({ where: { debateId } });
  const intro =
    `Au programme : ${n} match${n > 1 ? "s" : ""}. ` +
    (posts.length
      ? `${posts.length} fiche${posts.length > 1 ? "s" : ""} d'analyse sur la table, chacun présente les siennes, puis on en discute pour faire le billet.`
      : "Aucun match ne dégage de tendance assez nette pour une fiche : on part des cotes et de l'actualité.") +
    (candidates ? "" : " Pas encore de cotes publiées : on ne pourra rien proposer au bulletin.");
  await db.debateMessage.create({ data: { debateId, agentId: "CHAIRMAN", round: 0, stance: "MODERATION", content: intro } });
  for (const p of posts) await db.debateMessage.create({ data: { debateId, agentId: scanAuthor(p.pick), round: 0, stance: "SCAN", content: SCAN_PREFIX + JSON.stringify(p) } });
}

/* ------------------------------------------------------------------ avancement pas à pas */

export type AdvanceResult =
  | { done: true }
  | { done: false; waitSeconds?: number; busy?: boolean; daily?: boolean };

/** En ligne, une étape doit tenir dans le délai d'une fonction serverless (~26 s) : au-delà de ce budget, aucun nouvel essai n'est lancé. */
const STEP_BUDGET_MS =
  Number(process.env.DEBATE_STEP_BUDGET_SECONDS || 12) * 1000;

/**
 * Fait avancer le débat d'UNE étape : préparation du dossier, une intervention d'agent ou une décision du Chairman.
 * Protégé par un verrou en base (deux appels simultanés ne jouent jamais la même étape).
 *  - quota du fournisseur atteint : rien n'est enregistré, `waitSeconds` indique quand réessayer ;
 *  - verrou pris par un autre appel : `busy`.
 */
export async function advanceDebate(debateId: string): Promise<AdvanceResult> {
  const now = new Date();
  const lockMs = isServerless() ? 60_000 : 30 * 60_000;
  const got = await db.debate.updateMany({
    where: {
      id: debateId,
      status: "RUNNING",
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
    },
    data: { lockedUntil: new Date(now.getTime() + lockMs), heartbeatAt: now },
  });
  if (!got.count) {
    const d = await db.debate.findUnique({
      where: { id: debateId },
      select: { status: true },
    });
    if (d?.status !== "RUNNING") {
      // arrêté par l'utilisateur pendant qu'aucune étape ne tournait
      if (d?.status === "CANCELLED") await closeCancelled(debateId);
      return { done: true };
    }
    return { done: false, busy: true };
  }
  try {
    const row = await db.debate.findUnique({
      where: { id: debateId },
      select: { state: true },
    });
    if (!row?.state) {
      const st = await initState(debateId);
      await saveState(debateId, st);
      return { done: false };
    }
    const st = JSON.parse(row.state) as DebateState;
    if (st.v !== 2) {
      await failDebate(debateId, "Analyse lancée avec l'ancienne version du Lab : relancez-la.", "ERROR");
      return { done: true };
    }
    const deadline = isServerless() ? Date.now() + STEP_BUDGET_MS : null;
    const finished = await runStep(debateId, st, deadline);
    if (!finished) await saveState(debateId, st);
    return { done: finished };
  } catch (e) {
    if (e instanceof EngineRateLimitError) {
      console.warn(`[lab] analyse ${debateId} : quota du moteur, nouvel essai dans ${e.waitSeconds} s (${e.message})`);
      return {
        done: false,
        waitSeconds: Math.min(Math.max(e.waitSeconds, 2), 90),
        daily: /jour/i.test(e.message),
      };
    }
    if (e instanceof StepDeadline) return { done: false, waitSeconds: 1 };
    if (e instanceof Cancelled) {
      await failDebate(
        debateId,
        "Débat arrêté par l'utilisateur.",
        "CANCELLED",
      );
      return { done: true };
    }
    await failDebate(
      debateId,
      e instanceof Error ? e.message : String(e),
      "ERROR",
    );
    return { done: true };
  } finally {
    await db.debate
      .updateMany({ where: { id: debateId }, data: { lockedUntil: null } })
      .catch(() => {});
  }
}

async function closeCancelled(debateId: string) {
  const d = await db.debate.findUnique({
    where: { id: debateId },
    select: { finishedAt: true },
  });
  if (!d?.finishedAt)
    await failDebate(debateId, "Débat arrêté par l'utilisateur.", "CANCELLED");
}

async function saveState(debateId: string, st: DebateState) {
  await db.debate.updateMany({
    where: { id: debateId, status: "RUNNING" },
    data: { state: JSON.stringify(st), heartbeatAt: new Date() },
  });
}

/** En local : une tâche de fond enchaîne les étapes (et patiente si le quota du fournisseur est atteint). */
async function runDebateJob(debateId: string) {
  const beat = setInterval(() => {
    db.debate
      .update({ where: { id: debateId }, data: { heartbeatAt: new Date() } })
      .catch(() => {});
  }, HEARTBEAT_MS);
  try {
    for (;;) {
      const r = await advanceDebate(debateId);
      if (r.done) break;
      if (r.waitSeconds || r.busy)
        await new Promise((res) =>
          setTimeout(res, (r.waitSeconds ?? 3) * 1000),
        );
    }
  } catch (e) {
    await failDebate(
      debateId,
      e instanceof Error ? e.message : String(e),
      "ERROR",
    ).catch(() => {});
  } finally {
    clearInterval(beat);
  }
}


const VOTE_WORD: Record<VoteKind, string> = { POUR: "Pour", CONTRE: "Contre", VETO: "Veto", ANNULER: "Annule", REEVALUER: "Réévalue" };

const TIER_LABEL: Record<Tier, string> = { PRUDENT: "Prudent", EQUILIBRE: "Équilibré", AUDACIEUX: "Audacieux" };
const TIER_TITLE: Record<Tier, string> = {
  PRUDENT: "Le plus sûr",
  EQUILIBRE: "Le meilleur rapport risque / gain",
  AUDACIEUX: "Le coup à tenter",
};

/** Capital fictif actuel (bankroll de l'utilisateur), pour la mise conseillée. */
export async function currentCapital() {
  const [settings, bets] = await Promise.all([
    db.bankrollSettings.findUnique({ where: { id: 1 } }),
    db.bet.findMany({ select: { status: true, stake: true, odds: true, settledOdds: true, bonus: true, freebet: true } }),
  ]);
  return summarize(settings?.initialCapital ?? DEFAULT_INITIAL_CAPITAL, bets as Parameters<typeof summarize>[1]).currentCapital;
}

/** Joue la prochaine tâche de la file. Modifie `st` ; renvoie true si l'analyse est close. */
async function runStep(
  debateId: string,
  st: DebateState,
  deadline: number | null,
): Promise<boolean> {
  const { engine } = activeEngine();
  const engineId = activeEngine().id;
  const byRef = new Map(st.candidates.map((c) => [c.ref, c]));

  const ensureRunning = async () => {
    const d = await db.debate.findUnique({
      where: { id: debateId },
      select: { status: true },
    });
    if (d?.status !== "RUNNING") throw new Cancelled();
  };

  const say = async (
    agentId: AgentId,
    round: number,
    stance: Stance,
    content: string,
    replyAgent: AgentId | null,
    suggestionId?: string,
    /** version donnée aux spécialistes suivants (avec les références C#, N#) ; l'utilisateur lit `content` */
    internal?: string,
  ) => {
    const replyTo = replyAgent
      ? [...st.said].reverse().find((m) => m.agentId === replyAgent)
      : undefined;
    const msg = await db.debateMessage.create({
      data: {
        debateId,
        agentId,
        round,
        stance,
        content,
        replyToId: replyTo?.id,
        suggestionId,
      },
    });
    st.said.push({ id: msg.id, agentId, round, content: internal ?? content });
    await markCited(debateId, internal ?? content);
  };

  const context = (mission: string) =>
    [
      st.brief,
      "",
      "DISCUSSION JUSQU'ICI :",
      st.said.length
        ? st.said
            .slice(-TRANSCRIPT_WINDOW)
            .map((m) => `${NAME[m.agentId]} : ${m.content}`)
            .join("\n")
        : "(tu ouvres la discussion)",
      "",
      `TA MISSION : ${mission}`,
      "Réfère-toi aux candidats par leur référence C# (exactement comme dans la table). Réponds à ce qu'ont dit les spécialistes précédents quand c'est utile.",
    ].join("\n");

  async function ask<T extends z.ZodTypeAny>(
    system: string,
    prompt: string,
    schema: object,
    parser: T,
  ): Promise<z.infer<T>> {
    let lastError = "";
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt && deadline && Date.now() > deadline)
        throw new StepDeadline();
      await ensureRunning();
      let raw: unknown;
      try {
        raw = await engine.completeJson({
          system,
          prompt: attempt
            ? `${prompt}\n\n(Ta réponse précédente était invalide : ${lastError}. Réponds plus brièvement et respecte exactement le format.)`
            : prompt,
          schema,
          temperature: attempt ? 0.2 : 0.5,
          attempt,
        });
      } catch (e) {
        if (!(e instanceof EngineParseError)) throw e;
        lastError = e.message;
        continue;
      }
      const parsed = parser.safeParse(raw);
      if (parsed.success) return parsed.data;
      lastError = parsed.error.issues
        .slice(0, 2)
        .map((i) => `${i.path.join(".")} ${i.message}`)
        .join(" ; ");
    }
    throw new EngineError(
      `Le modèle n'a pas produit de réponse valide (${lastError}).`,
    );
  }

  /**
   * Intervention d'un spécialiste : un titre, 1 à 3 points, et ses votes sur les candidats.
   * Contrôles de l'application : candidat existant, vote autorisé pour ce rôle,
   * veto du Scout seulement s'il cite une actualité N# du dossier de niveau A à C (sinon il compte comme CONTRE).
   */
  const speak = async (task: Extract<Task, { kind: "turn" }>, round: number, rules?: string) => {
    await ensureRunning();
    await db.debate.update({
      where: { id: debateId },
      data: { thinkingAgentId: task.agentId },
    });
    // sans IA disponible : votes par règles explicites, présentés comme tels
    const out: VoteTurn = rules
      ? ruleTurn(task.agentId, st.candidates, st.votes, st.news.length)
      : await ask(def(task.agentId).instructions, context(task.mission), voteTurnJsonSchema(task.votes), VoteTurnSchema);
    const check = (t: string) => (rules ? t : flagUnverified(t, st.brief));
    const plain = (t: string) => plainText(t, st.candidates, st.news);
    const lines = [
      rules ? `⚙ Règles de l'application (${rules}) — ${out.headline}` : check(out.headline),
      ...out.points.map((p) => `• ${check(p)}`),
    ];
    // affichage : une phrase d'argument, au plus un point, références et sigles traduits
    const shown = [rules ? `⚙ Avis automatique (${rules}) : ${plain(out.headline)}` : plain(check(out.headline)), ...out.points.slice(0, 1).map((p) => `• ${plain(check(p))}`)];
    const solidNews = new Set(st.news.filter((n) => ["A", "B", "C"].includes(n.level)).map((n) => n.ref));
    const seen = new Set<string>();
    for (const v of out.votes) {
      const ref = /\bC\d+\b/i.exec(v.candidate)?.[0]?.toUpperCase();
      const c = ref ? byRef.get(ref) : undefined;
      if (!c || seen.has(c.ref)) continue;
      seen.add(c.ref);
      let vote: VoteKind = task.votes.includes(v.vote) ? v.vote : "CONTRE";
      if (vote === "VETO" && !(/\bN\d+\b/.exec(v.reason)?.[0] && solidNews.has(/\bN\d+\b/.exec(v.reason)![0]))) vote = "CONTRE";
      // actions du Contrarian : seulement avec une preuve vérifiable du dossier, sinon simple CONTRE
      const evidence = v.evidence?.trim() ?? "";
      const proof = grounded(evidence || v.reason, st.brief, st.news.map((n) => n.ref));
      const alt = vote === "REEVALUER" ? byRef.get(/\bC\d+\b/i.exec(v.alternative ?? "")?.[0]?.toUpperCase() ?? "") : undefined;
      if ((vote === "ANNULER" || vote === "REEVALUER") && !proof) vote = "CONTRE";
      if (vote === "REEVALUER" && (!alt || alt.matchId !== c.matchId || alt.ref === c.ref)) vote = "CONTRE";
      const why = `${v.reason}${(vote === "ANNULER" || vote === "REEVALUER") && evidence ? ` (preuve : ${evidence})` : ""}`;
      // effet sur le ticket : ANNULER exclut le pari (comme un veto) ; REEVALUER = contre ce pari, pour l'alternative
      st.votes.push({ agentId: task.agentId, candidate: c.ref, vote: vote === "ANNULER" ? "VETO" : vote === "REEVALUER" ? "CONTRE" : vote, reason: why });
      if (vote === "REEVALUER" && alt && !seen.has(alt.ref)) {
        seen.add(alt.ref);
        st.votes.push({ agentId: task.agentId, candidate: alt.ref, vote: "POUR", reason: `meilleure couverture que ${candLabel(c)} : ${v.reason}` });
      }
      lines.push(`${VOTE_WORD[vote]} ${candLabel(c)}${alt && vote === "REEVALUER" ? ` → ${candLabel(alt)}` : ""} — ${check(why)}`);
      const altTxt = alt && vote === "REEVALUER" ? `. Plutôt : ${plainPick(alt)} à ${fmt(alt.odds)}` : "";
      shown.push(`${VOTE_WORD[vote]} ${plainPick(c)} · ${c.matchLabel} · ${fmt(c.odds)} — ${plain(check(v.reason)).replace(/[.\s]+$/, "")}${altTxt}${(vote === "ANNULER" || vote === "REEVALUER") && evidence ? ` (preuve : ${plain(evidence).replace(/[.\s]+$/, "")})` : ""}`);
    }
    await say(task.agentId, round, task.stance, shown.join("\n"), task.defaultReply, undefined, lines.join("\n"));
  };

  /** Le ticket : construit par l'application à partir des chiffres et des votes, commenté par le Chairman. */
  const ticket = async (round: number) => {
    await ensureRunning();
    await db.debate.update({
      where: { id: debateId },
      data: { thinkingAgentId: "CHAIRMAN" },
    });
    const support = tallyVotes(st.votes);
    const options = buildTicket(st.candidates, support);
    const capital = await currentCapital();
    const describe = (o: TicketOption) =>
      `${o.tier} : ${o.legs.map((c) => `${candLabel(c)} [pour : ${(support.get(c.ref)?.pour ?? []).map((a) => NAME[a]).join(", ") || "personne"} ; contre : ${(support.get(c.ref)?.contre ?? []).map((a) => NAME[a]).join(", ") || "personne"}]`).join(" + ")} ; cote totale ${fmt(o.odds)} ; probabilité ${pct0(o.p)} ; EV ${signed(o.ev)}${o.relaxed ? " (seuil de probabilité non atteint : option faute de mieux)" : ""}`;
    let notes: ChairNotes = { headline: "", notes: [] };
    if (options.length) {
      try {
        notes = await ask(
          def("CHAIRMAN").instructions,
          context(
            `L'application a construit ces options à partir des chiffres et de vos votes (tu ne les modifies pas) :\n${options.map(describe).join("\n")}\nConclus en une phrase simple (headline : ce que tu joues en priorité et pourquoi), puis une phrase courte par option : pourquoi y croire et le risque principal. Nomme les équipes en clair, sans code (C#, M#) ni sigle (EV).`,
          ),
          chairNotesJsonSchema,
          ChairNotesSchema,
        );
      } catch (e) {
        if (!(e instanceof EngineError) || (e instanceof EngineRateLimitError && !(e instanceof EngineQuotaExhaustedError))) throw e;
        // commentaire du Chairman inexploitable ou IA épuisée : le ticket reste, avec un texte de l'application
      }
    }
    const saved: { id: string; o: TicketOption; text: string }[] = [];
    for (const o of options) {
      const legsSupport = o.legs.map((c) => ({
        ref: c.ref,
        pour: support.get(c.ref)?.pour ?? [],
        contre: support.get(c.ref)?.contre ?? [],
        votes: st.votes.filter((v) => v.candidate === c.ref).map((v) => ({ agentId: v.agentId, vote: v.vote, reason: clip(v.reason, 160) })),
      }));
      const rawNote = notes.notes.find((n) => n.option.toUpperCase() === o.tier)?.text;
      const note = rawNote ? plainText(rawNote, st.candidates, st.news) : undefined;
      const pour = new Set(legsSupport.flatMap((l) => l.pour));
      const contre = new Set(legsSupport.flatMap((l) => l.contre));
      const fallback = `Construit par l'application : ${pour.size ? `soutenu par ${[...pour].map((a) => def(a as AgentId).name).join(", ")}` : "aucun soutien explicite"}${contre.size ? `, réserves de ${[...contre].map((a) => def(a as AgentId).name).join(", ")}` : ""}.`;
      const text = `${note ?? fallback}${o.relaxed ? " Aucune combinaison n'atteignait le seuil de probabilité de ce niveau : c'est la moins risquée disponible." : ""}`;
      const stake = kellyStake(o.p, o.odds, capital);
      const kind = o.legs.length > 1 ? "COMBO" : "SINGLE";
      const s = await db.suggestion.create({
        data: {
          debateId,
          agentId: "CHAIRMAN",
          kind,
          market: kind === "COMBO" ? `Combiné ×${o.legs.length}` : o.legs[0]!.market,
          selection: o.legs.map((l) => l.selection).join(" + "),
          odds: Math.round(o.odds * 100) / 100,
          rationale: clip(`${TIER_TITLE[o.tier]} — ${text}`, 600),
          confidence: o.p,
          status: "PROPOSED",
          risk: o.tier,
          stake,
          expectedValue: o.ev,
          support: JSON.stringify({ legs: legsSupport, relaxed: o.relaxed, capital }),
          legs: {
            create: o.legs.map((l, i) => ({
              matchId: l.matchId,
              matchLabel: l.matchLabel,
              competition: l.competition,
              market: l.market,
              selection: l.selection,
              odds: l.odds,
              bookmaker: l.bookmaker,
              winamax: l.winamax,
              estimatedProbability: l.pFinal,
              marketProb: l.pMarket,
              modelProb: l.pModel,
              position: i,
            })),
          },
        },
      });
      saved.push({ id: s.id, o, text });
    }
    await saveCarte(options, support, capital);
    return { headline: notes.headline, saved, capital };
  };

  /**
   * « À la carte » : paris simples soutenus par les spécialistes mais absents des 3 tickets
   * (buteur, les deux équipes marquent, double chance…), un par match et par type de pari, 5 au plus.
   */
  const saveCarte = async (options: TicketOption[], support: ReturnType<typeof tallyVotes>, capital: number) => {
    const used = new Set(options.flatMap((o) => o.legs.map((l) => l.ref)));
    const family = (c: Candidate) => (c.market.startsWith("Plus/Moins") ? "buts" : c.market);
    const taken = new Set<string>();
    // d'abord les avis des fiches que la discussion n'a pas rejetés, puis les autres paris soutenus
    const fiche = new Set(st.fiches ?? []);
    const picks = st.candidates
      .filter((c) => !used.has(c.ref) && !support.get(c.ref)?.veto && (support.get(c.ref)?.score ?? 0) >= (fiche.has(c.ref) ? 0 : 1) && c.odds >= 1.2)
      .sort((a, b) => Number(fiche.has(b.ref)) - Number(fiche.has(a.ref)) || (support.get(b.ref)?.score ?? 0) - (support.get(a.ref)?.score ?? 0) || b.ev - a.ev)
      .filter((c) => {
        const k = `${c.matchId}|${family(c)}`;
        if (taken.has(k)) return false;
        taken.add(k);
        return true;
      })
      .slice(0, 8);
    // joueur décisif : le buteur le plus probable selon les données de la saison, s'il n'a pas été écarté
    if (!picks.some((c) => c.market === "Buteur")) {
      const star = st.candidates
        .filter((c) => c.market === "Buteur" && c.pModel !== null && !used.has(c.ref) && !support.get(c.ref)?.veto && (support.get(c.ref)?.score ?? 0) >= 0)
        .sort((a, b) => b.pFinal - a.pFinal)[0];
      if (star) picks.push(star);
    }
    for (const c of picks) {
      const sup = support.get(c.ref) ?? { score: 0, veto: false, pour: [], contre: [] };
      const votes = st.votes.filter((v) => v.candidate === c.ref).map((v) => ({ agentId: v.agentId, vote: v.vote, reason: clip(v.reason, 160) }));
      const pourNames = sup.pour.map((a) => def(a as AgentId).name);
      await db.suggestion.create({
        data: {
          debateId,
          agentId: "CHAIRMAN",
          kind: "SINGLE",
          market: c.market,
          selection: c.selection,
          odds: c.odds,
          rationale: clip(`${fiche.has(c.ref) ? "Avis de la fiche d'analyse" : "Pari simple"} — ${pourNames.length ? `Soutenu par ${pourNames.join(", ")}` : fiche.has(c.ref) ? "Tiré des chiffres domicile / extérieur" : "Joueur décisif proposé par l'application (buteur le plus probable selon la saison)"}${sup.contre.length ? `, réserves de ${sup.contre.map((a) => def(a as AgentId).name).join(", ")}` : ""}.${c.info ? ` ${c.info.charAt(0).toUpperCase()}${c.info.slice(1)}.` : ""}${c.bookmaker.endsWith("(UK)") ? " Cote d'un bookmaker britannique : à vérifier chez un opérateur français." : ""}`, 600),
          confidence: c.pFinal,
          status: "PROPOSED",
          risk: "CARTE",
          stake: kellyStake(c.pFinal, c.odds, capital),
          expectedValue: c.ev,
          support: JSON.stringify({ legs: [{ ref: c.ref, pour: sup.pour, contre: sup.contre, votes }], relaxed: false, capital }),
          legs: {
            create: [{ matchId: c.matchId, matchLabel: c.matchLabel, competition: c.competition, market: c.market, selection: c.selection, odds: c.odds, bookmaker: c.bookmaker, winamax: c.winamax, estimatedProbability: c.pFinal, marketProb: c.pMarket, modelProb: c.pModel, position: 0 }],
          },
        },
      });
    }
  };

  const finalize = async (round: number, result: Awaited<ReturnType<typeof ticket>>) => {
    const lines: string[] = [];
    if (result.saved.length) {
      lines.push(plainText(result.headline, st.candidates, st.news) || "Voici trois tickets, du plus sûr au plus osé.");
      for (const { o } of result.saved) {
        const stake = kellyStake(o.p, o.odds, result.capital);
        lines.push(
          `• ${TIER_LABEL[o.tier]} — ${o.legs.map((l) => (l.market === "1X2" && l.selection !== "X" ? plainPick(l) : `${plainPick(l)} (${l.matchLabel})`)).join(" + ")} à ${fmt(o.odds)} : ${plainChance(o.p)} ; ${plainValue(o.ev)}${stake > 0 ? `, mise conseillée ${fmt(stake)} €` : ", donc pas de mise conseillée"}.`,
        );
      }
    } else {
      lines.push("Aucune option exploitable : les matchs choisis n'ont pas de cote utilisable.");
    }
    for (const w of st.watch ?? [])
      lines.push(
        `• Joueur décisif à surveiller — ${w.name} (${w.team}, ${w.matchLabel}) : ${w.goals} buts cette saison${w.penalties ? ` dont ${w.penalties} sur penalty` : ""}, environ ${Math.round(w.p * 100)} % de chances de marquer selon nos calculs. Pas de cote buteur disponible pour l'instant (elle sort en général 1 à 2 jours avant le match, et certains championnats n'en ont pas chez nos bookmakers) : relancez l'analyse la veille pour la comparer.`,
      );
    if (st.ruleTurns)
      lines.push(
        `(${st.ruleTurns} avis automatique${st.ruleTurns > 1 ? "s" : ""} : IA indisponible à ce moment-là.)`,
      );
    const message = lines.join("\n") + (await citedSourcesNote(debateId, st.news));
    const verdict: Verdict = !result.saved.length
      ? "NO_OPPORTUNITY"
      : // « valeur » seulement si chaque sélection passe le test strict (EV > 3 %, modèle d'accord, cote récente)
        result.saved.some(({ o }) => o.ev > VALUE_MIN_EV && o.legs.every((l) => l.value))
        ? "OPPORTUNITY"
        : "OPTIONS";
    await say("CHAIRMAN", round, "SYNTHESIS", message, null, result.saved[0]?.id);
    await db.debate.update({
      where: { id: debateId },
      data: {
        status: "CLOSED",
        verdict,
        summary: clip(lines[0]!, 600),
        rounds: round,
        thinkingAgentId: null,
        finishedAt: new Date(),
        state: null,
      },
    });
    const firstMatch = st.candidates[0]?.matchId;
    await db.analysis.create({
      data: {
        agentId: "CHAIRMAN",
        matchId: firstMatch,
        debateId,
        mode: engineId,
        headline: result.saved.length
          ? `${result.saved.length} option${result.saved.length > 1 ? "s" : ""} de pari · ${result.headline}`.slice(0, 200)
          : "Aucune option exploitable",
        confidence: null,
        payload: JSON.stringify({
          verdict,
          options: result.saved.map((x) => ({ id: x.id, risk: x.o.tier, odds: x.o.odds, p: x.o.p, ev: x.o.ev })),
        }),
      },
    });
    invalidateTag(LAB_TAG);
  };

  const task = st.queue[0];
  if (!task) {
    await finalize(st.round, { headline: "", saved: [], capital: 0 });
    return true;
  }
  const round = st.round;

  if (task.kind === "turn") {
    // IA indisponible (quota du jour épuisé sur tous les modèles) ou réponse inexploitable après 3 essais :
    // l'intervention est jouée par les règles explicites de l'application, l'analyse va toujours au bout.
    // Un simple quota par minute n'est pas un échec : l'étape est rejouée quelques secondes plus tard.
    try {
      await speak(task, round);
      st.failStreak = 0;
    } catch (e) {
      const exhausted = e instanceof EngineQuotaExhaustedError;
      if (!(e instanceof EngineError) || (e instanceof EngineRateLimitError && !exhausted)) throw e;
      console.warn(`[lab] analyse ${debateId} : ${task.agentId} par règles — ${e.message}`);
      await speak(task, round, exhausted ? "IA indisponible : quota du jour épuisé" : "réponse de l'IA inexploitable");
      st.ruleTurns = (st.ruleTurns ?? 0) + 1;
    }
    st.queue.shift();
    return false;
  }

  await finalize(round, await ticket(round));
  return true;
}
