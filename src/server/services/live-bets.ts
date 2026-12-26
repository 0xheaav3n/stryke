import "server-only";
import { db } from "@/server/db";
import { betLiveState, goalsNeeded, liveProgress, type LiveProgress, type LiveState } from "@/features/bankroll/live-progress";
import { liveLabel } from "@/features/live/labels";
import { legPick } from "@/features/bankroll/combo";
import { betProfit } from "@/features/bankroll/calc";

const TEAM = { name: true, shortName: true, crestUrl: true } as const;

export interface LiveBet {
  id: string;
  kind: string;
  odds: number;
  stake: number;
  state: LiveState;
  legs: {
    label: string;
    matchLabel: string;
    status: string;
    live: LiveProgress | null;
    /** buts qu'il manque (sélection « buts » en cours), sinon null */
    need: number | null;
    match: { id: string; clock: string | null; homeScore: number | null; awayScore: number | null; home: { name: string; shortName: string; crestUrl: string | null }; away: { name: string; shortName: string; crestUrl: string | null } } | null;
  }[];
}

/** Mes paris en cours dont au moins un match se joue maintenant, avec l'état de chaque sélection au score actuel. */
export async function getLiveBets(): Promise<LiveBet[]> {
  const bets = await db.bet.findMany({
    where: { status: "PENDING", isDemo: false, legs: { some: { match: { status: "LIVE" } } } },
    orderBy: { placedAt: "asc" },
    select: {
      id: true,
      kind: true,
      odds: true,
      stake: true,
      legs: {
        orderBy: { position: "asc" },
        select: {
          market: true,
          selection: true,
          matchLabel: true,
          status: true,
          match: { select: { id: true, status: true, livePhase: true, minute: true, injuryTime: true, homeScore: true, awayScore: true, homeTeam: { select: TEAM }, awayTeam: { select: TEAM } } },
        },
      },
    },
  });
  return bets.map((b) => {
    const legs = b.legs.map((l) => {
      const m = l.match;
      const scored = m && m.homeScore != null && m.awayScore != null;
      const live = l.status === "PENDING" && m && scored && (m.status === "LIVE" || m.status === "FINISHED") ? liveProgress(l.market, l.selection, m.homeScore!, m.awayScore!) : null;
      return {
        label: legPick(l.matchLabel, l.market, l.selection),
        matchLabel: l.matchLabel,
        status: l.status,
        live,
        need: live && live.state !== "won" && live.state !== "lost" && scored ? goalsNeeded(l.market, l.selection, m!.homeScore!, m!.awayScore!) : null,
        match: m ? { id: m.id, clock: m.status === "LIVE" ? liveLabel(m) : m.status === "FINISHED" ? "terminé" : null, homeScore: m.homeScore, awayScore: m.awayScore, home: m.homeTeam, away: m.awayTeam } : null,
      };
    });
    return { id: b.id, kind: b.kind, odds: b.odds, stake: b.stake, state: betLiveState(legs), legs };
  });
}


export interface SettledBet {
  id: string;
  status: "WON" | "LOST";
  kind: string;
  odds: number;
  stake: number;
  profit: number;
  legs: { label: string; status: string; score: string | null }[];
}

/** Paris réglés depuis 36 h (pour l'animation « gagné » / « perdu » à l'ouverture de l'app). */
export async function getRecentSettled(now = new Date()): Promise<SettledBet[]> {
  const bets = await db.bet.findMany({
    where: { status: { in: ["WON", "LOST"] }, isDemo: false, settledAt: { gte: new Date(now.getTime() - 36 * 3600_000) } },
    orderBy: { settledAt: "desc" },
    take: 10,
    select: {
      id: true,
      status: true,
      kind: true,
      odds: true,
      settledOdds: true,
      stake: true,
      bonus: true,
      freebet: true,
      legs: { orderBy: { position: "asc" }, select: { matchLabel: true, market: true, selection: true, status: true, match: { select: { homeScore: true, awayScore: true } } } },
    },
  });
  return bets.map((b) => ({
    id: b.id,
    status: b.status as "WON" | "LOST",
    kind: b.kind,
    odds: b.settledOdds ?? b.odds,
    stake: b.stake,
    profit: Math.round(betProfit(b) * 100) / 100,
    legs: b.legs.map((l) => ({ label: legPick(l.matchLabel, l.market, l.selection), status: l.status, score: l.match && l.match.homeScore != null ? `${l.match.homeScore}-${l.match.awayScore}` : null })),
  }));
}
