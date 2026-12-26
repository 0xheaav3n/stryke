import "server-only";
import { db } from "@/server/db";
import { DAILY_RELEASE_MIN, parisDayBounds } from "@/server/agents/orchestrator";
import { parisMinutes } from "@/lib/paris-time";
import { buildDayReview, reviewOffset, type DayReview } from "@/server/agents/day-review";

/**
 * Bilan du jour : les pronostics de la table (billet et analyses d'un match) des matchs du jour, avec leur résultat
 * et ce que l'utilisateur a joué. La veille reste visible jusqu'au billet de midi, puis le bilan passe au jour même.
 */
export async function getDayReview(now = new Date()): Promise<DayReview | null> {
  const { start, end, day } = parisDayBounds(now, reviewOffset(parisMinutes(now), DAILY_RELEASE_MIN));
  const dayMatches = await db.match.findMany({ where: { kickoff: { gte: start, lt: end }, isDemo: false }, select: { id: true } });
  if (!dayMatches.length) return null;
  const ids0 = dayMatches.map((m) => m.id);
  // les pronos du Lab (prono sûr, belle surprise, joueur) ; à défaut, ceux du billet des consultants
  const lab = await db.suggestion.count({ where: { risk: { startsWith: "LAB_" }, legs: { some: { matchId: { in: ids0 } } } } });
  const suggestions = await db.suggestion.findMany({
    where: {
      ...(lab ? { risk: { startsWith: "LAB_" } } : { risk: "PRONO" }),
      // une analyse remplacée par une version plus récente ne compte plus
      debate: { status: "CLOSED", versions: { none: {} } },
      legs: { some: { matchId: { in: dayMatches.map((m) => m.id) } } },
    },
    select: {
      odds: true,
      support: true,
      result: true,
      createdAt: true,
      legs: { orderBy: { position: "asc" }, take: 1, select: { matchId: true, matchLabel: true, market: true, selection: true, odds: true, result: true } },
    },
  });
  const picks = suggestions.flatMap((s) => {
    const leg = s.legs[0];
    if (!leg?.matchId) return [];
    let support: { extra?: boolean; unpriced?: boolean; confiance?: string; kind?: string } = {};
    try {
      support = s.support ? JSON.parse(s.support) : {};
    } catch {
      /* ancien format */
    }
    return [
      {
        matchId: leg.matchId,
        market: leg.market,
        selection: leg.selection,
        odds: leg.odds,
        extra: !!support.extra,
        unpriced: !!support.unpriced,
        confiance: support.confiance ?? null,
        kind: support.kind ?? null,
        result: leg.result ?? s.result,
        createdAt: s.createdAt,
        matchLabel: leg.matchLabel,
      },
    ];
  });
  if (!picks.length) return null;
  const ids = [...new Set(picks.map((p) => p.matchId))];
  const [matches, legs] = await Promise.all([
    db.match.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        kickoff: true,
        status: true,
        homeScore: true,
        awayScore: true,
        htHome: true,
        htAway: true,
        homeTeam: { select: { shortName: true } },
        awayTeam: { select: { shortName: true } },
        competition: { select: { name: true } },
      },
    }),
    // ce que l'utilisateur a joué sur ces matchs (simples et sélections de combinés)
    db.betLeg.findMany({
      where: { matchId: { in: ids }, bet: { isDemo: false, status: { not: "CANCELLED" } } },
      select: { matchId: true, market: true, selection: true },
    }),
  ]);
  return buildDayReview({
    day,
    now,
    picks,
    played: legs,
    matches: matches.map((m) => ({
      id: m.id,
      label: picks.find((p) => p.matchId === m.id)?.matchLabel ?? `${m.homeTeam.shortName} – ${m.awayTeam.shortName}`,
      competition: m.competition.name,
      kickoff: m.kickoff,
      status: m.status,
      homeScore: m.homeScore,
      awayScore: m.awayScore,
      htHome: m.htHome,
      htAway: m.htAway,
    })),
  });
}
