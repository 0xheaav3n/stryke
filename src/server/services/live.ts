import "server-only";
import { db } from "@/server/db";
import { ACTIVE_PROVIDER_ID } from "@/server/data-sources/registry";
import { ingestFromProvider } from "@/server/data-sources/ingest";
import { realLiveProvider } from "@/server/data-sources/real/provider";
import { APP_TIMEZONE } from "@/lib/config";

/** Intervalle minimal entre deux appels à la source (budget gratuit : 10 requêtes/minute). */
const MIN_INTERVAL_MS = Math.max(15, Number(process.env.LIVE_REFRESH_SECONDS || 30)) * 1000;

interface RefreshState {
  at: Date | null;
  ok: boolean;
  error: string | null;
}
const state: RefreshState = { at: null, ok: true, error: null };
let inflight: Promise<void> | null = null;

/**
 * Rafraîchit les matchs du jour depuis la source réelle, au plus une fois par intervalle,
 * quel que soit le nombre d'écrans ouverts. Règle automatiquement les sélections des matchs terminés.
 */
export async function refreshLive(): Promise<RefreshState> {
  if (ACTIVE_PROVIDER_ID !== "real") return state;
  if (state.at && Date.now() - state.at.getTime() < MIN_INTERVAL_MS) return state;
  if (!inflight) {
    inflight = (async () => {
      const now = new Date();
      const res = await ingestFromProvider(db, realLiveProvider, { from: now, to: now }, now, { quiet: true });
      state.at = now;
      state.ok = res.ok;
      state.error = res.ok ? null : res.error;
    })().finally(() => {
      inflight = null;
    });
  }
  await inflight;
  return state;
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
  const { start, end } = todayBounds();
  const rows = await db.match.findMany({
    where: { source: ACTIVE_PROVIDER_ID, OR: [{ kickoff: { gte: start, lt: end } }, { status: "LIVE" }] },
    include: { homeTeam: true, awayTeam: true, competition: true, _count: { select: { odds: true } } },
    orderBy: { kickoff: "asc" },
  });
  const rank = (s: string) => (s === "LIVE" ? 0 : s === "SCHEDULED" ? 1 : 2);
  rows.sort((a, b) => rank(a.status) - rank(b.status) || a.kickoff.getTime() - b.kickoff.getTime());
  return {
    source: ACTIVE_PROVIDER_ID,
    isReal: ACTIVE_PROVIDER_ID === "real",
    refreshedAt: state.at?.toISOString() ?? null,
    error: state.error,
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
    })),
  };
}
