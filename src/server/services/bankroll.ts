import "server-only";
import { db } from "@/server/db";
import { DEFAULT_INITIAL_CAPITAL } from "@/lib/config";
import { cacheLife, cacheTag } from "next/cache";
import { BANKROLL_TAG } from "@/server/cache";
import { breakdown, capitalTimeline, pickRecord, summarize } from "@/features/bankroll/calc";
import { exposures, simulate } from "@/features/bankroll/risk";

export async function getSettings() {
  return (
    (await db.bankrollSettings.findUnique({ where: { id: 1 } })) ??
    (await db.bankrollSettings.create({ data: { id: 1, initialCapital: DEFAULT_INITIAL_CAPITAL } }))
  );
}

/**
 * Date d'un pari pour la courbe : la fin de son dernier match quand tous ses matchs sont connus (≈ coup d'envoi + 2 h),
 * sinon son règlement. Un résultat saisi à la main plusieurs jours après reste ainsi sur le jour du match.
 */
function playedAt(b: { settledAt: Date | null; placedAt: Date; match: { kickoff: Date } | null; legs: { match: { kickoff: Date } | null }[] }): Date | null {
  const kickoffs = b.legs.length ? b.legs.map((l) => l.match?.kickoff ?? null) : [b.match?.kickoff ?? null];
  if (!kickoffs.length || kickoffs.some((k) => !k)) return b.settledAt;
  return new Date(Math.max(...kickoffs.map((k) => k!.getTime())) + 2 * 3600_000);
}

export async function getBankroll() {
  "use cache";
  cacheTag(BANKROLL_TAG);
  cacheLife({ stale: 30, revalidate: 300, expire: 3600 });
  const [settings, bets, agents] = await Promise.all([
    getSettings(),
    db.bet.findMany({
      orderBy: { placedAt: "desc" },
      include: {
        agent: true,
        match: { select: { kickoff: true, status: true } },
        legs: { orderBy: { position: "asc" }, include: { match: { select: { kickoff: true, status: true } } } },
      },
    }),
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
    timeline: capitalTimeline(settings.initialCapital, bets, firstBet, (b) => playedAt(b as (typeof bets)[number])),
    byCompetition: breakdown(bets, (b) => b.competition || "Sans compétition"),
    byMarket: breakdown(bets, (b) => b.market),
    byAgent: breakdown(bets, (b) => (b.agentId ? agentName.get(b.agentId) ?? b.agentId : "Manuel (sans agent)")),
    hasDemoBets: bets.some((b) => b.isDemo),
    /** matchs présents dans plusieurs tickets en attente */
    exposures: exposures(bets),
    /** 30 prochains paris au même style, sans avance : ce que le hasard peut faire */
    simulation: simulate(bets, summary.currentCapital),
    /** premier lancement : capital de départ pas encore choisi et aucun pari */
    needsSetup: !settings.configuredAt && bets.length === 0,
  };
}
