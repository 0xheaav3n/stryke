import type { PrismaClient } from "@/generated/prisma/client";

/**
 * Supprime toutes les données fictives (mode DEMO) : matchs, équipes, compétitions, cotes,
 * paris et débats d'exemple. Les réglages de bankroll et les agents sont conservés.
 */
export async function purgeDemo(db: PrismaClient) {
  const ids = (await db.match.findMany({ where: { source: "demo" }, select: { id: true } })).map((m) => m.id);
  const onDemo = { in: ids };
  return db.$transaction(async (tx) => {
    const bets = await tx.bet.deleteMany({
      where: { OR: [{ isDemo: true }, { matchId: onDemo }, { legs: { some: { matchId: onDemo } } }] },
    });
    const debates = await tx.debate.deleteMany({
      where: { OR: [{ mode: "DEMO_STATIC" }, { matchId: onDemo }, { matchLinks: { some: { matchId: onDemo } } }] },
    });
    await tx.analysis.deleteMany({ where: { OR: [{ mode: "DEMO_STATIC" }, { matchId: onDemo }] } });
    await tx.oddsQuote.deleteMany({ where: { matchId: onDemo } });
    await tx.matchStat.deleteMany({ where: { matchId: onDemo } });
    await tx.matchEvent.deleteMany({ where: { matchId: onDemo } });
    await tx.lineupPlayer.deleteMany({ where: { matchId: onDemo } });
    await tx.standing.deleteMany({ where: { source: "demo" } });
    const matches = await tx.match.deleteMany({ where: { source: "demo" } });
    await tx.team.deleteMany({ where: { source: "demo" } });
    await tx.competition.deleteMany({ where: { source: "demo" } });
    await tx.syncLog.deleteMany({ where: { source: "demo" } });
    await tx.alert.deleteMany({ where: { source: "demo" } });
    return { matches: matches.count, bets: bets.count, debates: debates.count };
  });
}
