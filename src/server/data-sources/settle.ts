import type { PrismaClient } from "@/generated/prisma/client";
import { resolveLegs, settleByScore } from "@/features/bankroll/combo";

/**
 * Règle les sélections en attente dont le match est terminé, à partir du score final réel stocké.
 * Les marchés non réglables avec le score seul restent en attente (réglage manuel).
 * Renvoie le nombre de sélections réglées.
 */
export async function settleFromResults(db: PrismaClient) {
  const legs = await db.betLeg.findMany({
    where: { status: "PENDING", matchId: { not: null }, bet: { status: "PENDING" }, match: { status: "FINISHED", isDemo: false } },
    include: { match: true },
  });
  const touched = new Set<string>();
  let n = 0;
  for (const leg of legs) {
    const m = leg.match;
    if (!m || m.homeScore === null || m.awayScore === null) continue;
    const status = settleByScore(leg.market, leg.selection, m.homeScore, m.awayScore);
    if (!status) continue;
    await db.betLeg.update({ where: { id: leg.id }, data: { status } });
    touched.add(leg.betId);
    n++;
  }
  for (const betId of touched) {
    const bet = await db.bet.findUnique({ where: { id: betId }, include: { legs: true } });
    if (!bet) continue;
    const r = resolveLegs(bet.legs);
    await db.bet.update({
      where: { id: betId },
      data: { status: r.status, settledOdds: r.effectiveOdds, settledAt: r.status === "PENDING" ? null : new Date() },
    });
  }
  return n;
}
