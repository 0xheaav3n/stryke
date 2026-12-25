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
    const status = settleByScore(leg.market, leg.selection, m.homeScore, m.awayScore, m.htHome !== null && m.htAway !== null ? { h: m.htHome, a: m.htAway } : null);
    if (!status) continue;
    await db.betLeg.update({ where: { id: leg.id }, data: { status } });
    touched.add(leg.betId);
    n++;
  }
  for (const betId of touched) {
    const bet = await db.bet.findUnique({ where: { id: betId }, include: { legs: true } });
    // clos par cashout : le résultat des sélections ne change plus le pari
    if (!bet || bet.notes?.startsWith("Cashout")) continue;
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
 * final réel. Cote de clôture (CLV) : relevée dans l'heure avant le coup d'envoi (voir closingStatements) ; à défaut,
 * une cote en base relevée moins de 2 h avant le coup d'envoi. Sinon aucune : une cote ancienne fausserait la CLV.
 */
export const CLOSING_MAX_AGE_MS = 2 * 3600_000;

/** Une cote vaut cote de clôture si elle a été relevée dans les 2 h avant le coup d'envoi (5 min de tolérance après). */
export const isClosingQuote = (fetchedAt: Date, kickoff: Date) =>
  fetchedAt.getTime() >= kickoff.getTime() - CLOSING_MAX_AGE_MS && fetchedAt.getTime() <= kickoff.getTime() + 5 * 60_000;

/** Écrit la cote de clôture des sélections du Lab encore sans cote, pour les matchs donnés (juste après un relevé). */
export async function recordClosingOdds(db: PrismaClient, matchIds: string[]) {
  if (!matchIds.length) return 0;
  const legs = await db.suggestionLeg.findMany({
    where: { matchId: { in: matchIds }, closingOdds: null, result: null, suggestion: { risk: { not: null } } },
    select: { id: true, matchId: true, market: true, selection: true },
  });
  const matches = await db.match.findMany({
    where: { id: { in: [...new Set(legs.map((l) => l.matchId!))] } },
    select: { id: true, kickoff: true, odds: { select: { market: true, selection: true, price: true, fetchedAt: true } } },
  });
  let n = 0;
  for (const l of legs) {
    const m = matches.find((x) => x.id === l.matchId);
    const q = m?.odds.find((o) => o.market === l.market && o.selection === l.selection && isClosingQuote(o.fetchedAt, m.kickoff));
    if (!q) continue;
    await db.suggestionLeg.update({ where: { id: l.id }, data: { closingOdds: q.price } });
    n++;
  }
  return n;
}
export async function settleLabOptions(db: PrismaClient) {
  const legs = await db.suggestionLeg.findMany({
    where: { result: null, matchId: { not: null }, suggestion: { risk: { not: null }, result: null } },
    select: { id: true, suggestionId: true, matchId: true, market: true, selection: true, closingOdds: true },
  });
  if (!legs.length) return 0;
  const matches = await db.match.findMany({
    where: { id: { in: [...new Set(legs.map((l) => l.matchId!))] }, status: "FINISHED", isDemo: false },
    select: { id: true, kickoff: true, homeScore: true, awayScore: true, htHome: true, htAway: true, odds: { select: { market: true, selection: true, price: true, fetchedAt: true } } },
  });
  const byId = new Map(matches.map((m) => [m.id, m]));
  const touched = new Set<string>();
  for (const l of legs) {
    const m = byId.get(l.matchId!);
    if (!m || m.homeScore === null || m.awayScore === null) continue;
    const result = settleByScore(l.market, l.selection, m.homeScore, m.awayScore, m.htHome !== null && m.htAway !== null ? { h: m.htHome, a: m.htAway } : null);
    if (!result) continue;
    const closing = l.closingOdds ?? m.odds.find((o) => o.market === l.market && o.selection === l.selection && isClosingQuote(o.fetchedAt, m.kickoff))?.price ?? null;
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
