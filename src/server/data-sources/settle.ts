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
  await settleLabOptions(db).catch((e) => console.warn("[lab] suivi des options :", e instanceof Error ? e.message : e));
  return n;
}

/**
 * Suivi « papier » des options du Lab (aucun pari, aucune mise réelle) : chaque sélection est réglée à partir du score
 * final réel, avec sa cote de clôture (dernière cote connue avant le coup d'envoi) pour mesurer la CLV.
 */
export async function settleLabOptions(db: PrismaClient) {
  const legs = await db.suggestionLeg.findMany({
    where: { result: null, matchId: { not: null }, suggestion: { risk: { not: null }, result: null } },
    select: { id: true, suggestionId: true, matchId: true, market: true, selection: true },
  });
  if (!legs.length) return 0;
  const matches = await db.match.findMany({
    where: { id: { in: [...new Set(legs.map((l) => l.matchId!))] }, status: "FINISHED", isDemo: false },
    select: { id: true, homeScore: true, awayScore: true, odds: { select: { market: true, selection: true, price: true } } },
  });
  const byId = new Map(matches.map((m) => [m.id, m]));
  const touched = new Set<string>();
  for (const l of legs) {
    const m = byId.get(l.matchId!);
    if (!m || m.homeScore === null || m.awayScore === null) continue;
    const result = settleByScore(l.market, l.selection, m.homeScore, m.awayScore);
    if (!result) continue;
    const closing = m.odds.find((o) => o.market === l.market && o.selection === l.selection)?.price ?? null;
    await db.suggestionLeg.update({ where: { id: l.id }, data: { result, closingOdds: closing } });
    touched.add(l.suggestionId);
  }
  for (const id of touched) {
    const all = await db.suggestionLeg.findMany({ where: { suggestionId: id }, select: { result: true } });
    const result = all.some((x) => x.result === "LOST") ? "LOST" : all.every((x) => x.result === "WON") ? "WON" : null;
    if (result) await db.suggestion.update({ where: { id }, data: { result, settledAt: new Date() } });
  }
  return touched.size;
}
