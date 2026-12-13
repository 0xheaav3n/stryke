import "server-only";
import { followedMatchWhere } from "@/server/services/scope";
import { cacheLife, cacheTag } from "next/cache";
import { LAB_TAG } from "@/server/cache";
import { db } from "@/server/db";
import { activeEngineStatus } from "@/server/agents/engines";
import { reapOrphanDebates } from "@/server/agents/orchestrator";
import { ACTIVE_PROVIDER_ID } from "@/server/data-sources/registry";
import { breakdown } from "@/features/bankroll/calc";

export async function getEngineStatus() {
  return activeEngineStatus();
}

/** Matchs à venir de la source active, avec cotes, proposables à un débat. */
export async function getDebatableMatches(now = new Date()) {
  return db.match.findMany({
    where: { source: ACTIVE_PROVIDER_ID, ...followedMatchWhere(), status: "SCHEDULED", kickoff: { gt: new Date(now.getTime() + 10 * 60_000), lt: new Date(now.getTime() + 8 * 86400_000) } },
    include: { homeTeam: true, awayTeam: true, competition: true, _count: { select: { odds: true } } },
    orderBy: { kickoff: "asc" },
    take: 120,
  });
}

/** État complet d'un débat, pour l'affichage en direct. */
export async function getDebateLive(id: string) {
  return db.debate.findUnique({
    where: { id },
    include: {
      messages: { orderBy: { createdAt: "asc" }, include: { replyTo: { select: { agentId: true } } } },
      suggestions: { orderBy: { createdAt: "asc" }, include: { legs: { orderBy: { position: "asc" } }, bet: { select: { id: true } } } },
    },
  });
}

export async function getAiRoom() {
  await reapOrphanDebates();
  const debateWhere = { mode: { not: "DEMO_STATIC" } };
  const [agents, debates, bets, engine] = await Promise.all([
    db.agent.findMany({
      orderBy: { order: "asc" },
      include: { _count: { select: { messages: true, analyses: true, suggestions: true } } },
    }),
    db.debate.findMany({
      where: debateWhere,
      orderBy: { createdAt: "desc" },
      take: 5,
      include: {
        match: { include: { homeTeam: true, awayTeam: true, competition: true } },
        messages: { orderBy: { createdAt: "asc" }, include: { replyTo: { select: { agentId: true, content: true } } } },
        suggestions: { orderBy: { createdAt: "asc" }, include: { bet: { select: { id: true } }, legs: { orderBy: { position: "asc" } } } },
        matchLinks: { orderBy: { ref: "asc" }, include: { match: { include: { homeTeam: true, awayTeam: true, competition: true } } } },
        parent: { select: { id: true, createdAt: true, verdict: true } },
        versions: { select: { id: true, createdAt: true } },
        newsUsed: { orderBy: { id: "asc" }, include: { article: { include: { source: { select: { name: true } } } } } },
        impactsFrom: { where: { status: "PENDING" }, orderBy: { createdAt: "desc" }, include: { article: { include: { source: { select: { name: true } } } } } },
      },
    }),
    db.bet.findMany({ where: { agentId: { not: null } } }),
    getEngineStatus(),
  ]);
  const perf = new Map(breakdown(bets, (b) => b.agentId!).map((r) => [r.key, r]));
  return { agents: agents.map((a) => ({ ...a, perf: perf.get(a.id) ?? null })), debates, engine };
}

export async function getLatestAnalyses(take = 4) {
  "use cache";
  cacheTag(LAB_TAG);
  cacheLife({ stale: 30, revalidate: 600, expire: 3600 });
  return db.analysis.findMany({
    where: { mode: { not: "DEMO_STATIC" } },
    orderBy: { createdAt: "desc" },
    take,
    include: { agent: true, match: { include: { homeTeam: true, awayTeam: true } } },
  });
}

export async function getSuggestion(id: string) {
  return db.suggestion.findUnique({
    where: { id },
    include: { debate: { include: { match: { include: { homeTeam: true, awayTeam: true, competition: true } } } }, bet: true, legs: { orderBy: { position: "asc" } } },
  });
}
