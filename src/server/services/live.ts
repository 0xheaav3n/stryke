import "server-only";
import { followedMatchWhere } from "@/server/services/scope";
import { db } from "@/server/db";
import { ACTIVE_PROVIDER_ID } from "@/server/data-sources/registry";
import { dataFreshness, refreshTick } from "@/server/data-sources/auto-refresh";
import { APP_TIMEZONE } from "@/lib/config";

/** Intervalle d'actualisation du tableau du direct côté navigateur. */
const MIN_INTERVAL_MS = Math.max(15, Number(process.env.LIVE_REFRESH_SECONDS || 30)) * 1000;

/**
 * Fait avancer la mise à jour automatique d'une étape (scores du jour en priorité), au plus une requête
 * externe : la source n'est interrogée qu'au plus une fois par minute, quel que soit le nombre d'écrans ouverts.
 */
export async function refreshLive() {
  if (ACTIVE_PROVIDER_ID !== "real") return;
  await refreshTick(14_000).catch(() => {});
}

/** Bornes UTC de la journée en cours dans le fuseau de l'application. */
function todayBounds(now = new Date()) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const noonUtc = new Date(`${day}T12:00:00Z`);
  const local = new Date(noonUtc.toLocaleString("en-US", { timeZone: APP_TIMEZONE }));
  const offset = local.getTime() - noonUtc.getTime();
  const start = new Date(new Date(`${day}T00:00:00Z`).getTime() - offset);
  return { start, end: new Date(start.getTime() + 86400_000) };
}

export interface LiveMatchDto {
  id: string;
  competition: string;
  round: string | null;
  kickoff: string;
  status: string;
  livePhase: string | null;
  minute: number | null;
  injuryTime: number | null;
  homeScore: number | null;
  awayScore: number | null;
  htHome: number | null;
  htAway: number | null;
  home: { name: string; short: string; crest: string | null };
  away: { name: string; short: string; crest: string | null };
  hasOdds: boolean;
  /** buteurs (source ESPN), dans l'ordre du match */
  goals: { minute: number; side: string; player: string; detail: string | null }[];
}

export interface LiveBoardDto {
  source: string;
  isReal: boolean;
  refreshedAt: string | null;
  error: string | null;
  intervalSeconds: number;
  matches: LiveMatchDto[];
}

/** Matchs du jour (et ceux encore en cours d'hier soir), du plus « chaud » au plus calme. */
export async function getLiveBoard(): Promise<LiveBoardDto> {
  const { start } = todayBounds();
  return withoutStaleLive(await liveBoardFrom(start.toISOString()), Date.now());
}

/**
 * Garde-fou : si la source n'a pas confirmé la fin d'un match bien au-delà de sa durée possible,
 * il n'est plus affiché « en cours » mais « fin non confirmée », avec le dernier score connu.
 */
export function withoutStaleLive(board: LiveBoardDto, now: number): LiveBoardDto {
  return {
    ...board,
    matches: board.matches.map((m) => {
      if (m.status !== "LIVE") return m;
      const maxMs = (m.livePhase === "EXTRA_TIME" || m.livePhase === "PENALTY_SHOOTOUT" ? 3 * 60 + 20 : 2 * 60 + 40) * 60_000;
      return now - new Date(m.kickoff).getTime() > maxMs ? { ...m, status: "UNCONFIRMED", livePhase: null, minute: null } : m;
    }),
  };
}

/** Lecture directe de la base, sans cache : tous les écrans voient le même état au même instant. */
async function liveBoardFrom(startIso: string): Promise<LiveBoardDto> {
  const start = new Date(startIso);
  const end = new Date(start.getTime() + 86400_000);
  const fresh = await dataFreshness();
  const rows = await db.match.findMany({
    where: { source: ACTIVE_PROVIDER_ID, ...followedMatchWhere(), OR: [{ kickoff: { gte: start, lt: end } }, { status: "LIVE" }] },
    include: {
      homeTeam: true,
      awayTeam: true,
      competition: true,
      _count: { select: { odds: true } },
      events: { where: { type: "GOAL" }, orderBy: { minute: "asc" }, select: { minute: true, side: true, player: true, detail: true } },
    },
    orderBy: { kickoff: "asc" },
  });
  const rank = (s: string) => (s === "LIVE" ? 0 : s === "SCHEDULED" ? 1 : 2);
  rows.sort((a, b) => rank(a.status) - rank(b.status) || a.kickoff.getTime() - b.kickoff.getTime());
  return {
    source: ACTIVE_PROVIDER_ID,
    isReal: ACTIVE_PROVIDER_ID === "real",
    refreshedAt: fresh.liveAt,
    // une erreur ponctuelle de la source n'est pas montrée : seulement un retard réel de mise à jour
    error: fresh.error && (!fresh.liveAt || Date.now() - new Date(fresh.liveAt).getTime() > 20 * 60_000) ? "Mise à jour des scores retardée : nouvel essai automatique en cours." : null,
    intervalSeconds: MIN_INTERVAL_MS / 1000,
    matches: rows.map((m) => ({
      id: m.id,
      competition: m.competition.name,
      round: m.round,
      kickoff: m.kickoff.toISOString(),
      status: m.status,
      livePhase: m.livePhase,
      minute: m.minute,
      injuryTime: m.injuryTime,
      homeScore: m.homeScore,
      awayScore: m.awayScore,
      htHome: m.htHome,
      htAway: m.htAway,
      home: { name: m.homeTeam.name, short: m.homeTeam.shortName, crest: m.homeTeam.crestUrl },
      away: { name: m.awayTeam.name, short: m.awayTeam.shortName, crest: m.awayTeam.crestUrl },
      hasOdds: m._count.odds > 0,
      goals: m.events,
    })),
  };
}
