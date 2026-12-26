import "server-only";
import { db } from "@/server/db";
import { betLiveState, liveProgress, type LiveProgress, type LiveState } from "@/features/bankroll/live-progress";
import { liveLabel } from "@/features/live/labels";
import { legPick } from "@/features/bankroll/combo";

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
        match: m ? { id: m.id, clock: m.status === "LIVE" ? liveLabel(m) : m.status === "FINISHED" ? "terminé" : null, homeScore: m.homeScore, awayScore: m.awayScore, home: m.homeTeam, away: m.awayTeam } : null,
      };
    });
    return { id: b.id, kind: b.kind, odds: b.odds, stake: b.stake, state: betLiveState(legs), legs };
  });
}

