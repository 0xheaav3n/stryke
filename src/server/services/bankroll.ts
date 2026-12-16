import "server-only";
import { db } from "@/server/db";
import { DEFAULT_INITIAL_CAPITAL } from "@/lib/config";
import { cacheLife, cacheTag } from "next/cache";
import { BANKROLL_TAG } from "@/server/cache";
import { breakdown, capitalTimeline, pickRecord, summarize } from "@/features/bankroll/calc";

export async function getSettings() {
  return (
    (await db.bankrollSettings.findUnique({ where: { id: 1 } })) ??
    (await db.bankrollSettings.create({ data: { id: 1, initialCapital: DEFAULT_INITIAL_CAPITAL } }))
  );
}

export async function getBankroll() {
  "use cache";
  cacheTag(BANKROLL_TAG);
  cacheLife({ stale: 30, revalidate: 300, expire: 3600 });
  const [settings, bets, agents] = await Promise.all([
    getSettings(),
    db.bet.findMany({ orderBy: { placedAt: "desc" }, include: { agent: true, legs: { orderBy: { position: "asc" } } } }),
    db.agent.findMany({ orderBy: { order: "asc" } }),
  ]);
  const agentName = new Map(agents.map((a) => [a.id, a.name]));
  const summary = summarize(settings.initialCapital, bets);
  const firstBet = bets.length ? bets[bets.length - 1].placedAt : settings.updatedAt;
  return {
    settings,
    bets,
    summary,
    picks: pickRecord(bets),
    timeline: capitalTimeline(settings.initialCapital, bets, firstBet),
    byCompetition: breakdown(bets, (b) => b.competition || "Sans compétition"),
    byMarket: breakdown(bets, (b) => b.market),
    byAgent: breakdown(bets, (b) => (b.agentId ? agentName.get(b.agentId) ?? b.agentId : "Manuel (sans agent)")),
    hasDemoBets: bets.some((b) => b.isDemo),
    /** premier lancement : capital de départ pas encore choisi et aucun pari */
    needsSetup: !settings.configuredAt && bets.length === 0,
  };
}
