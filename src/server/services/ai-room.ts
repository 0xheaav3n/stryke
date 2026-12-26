import "server-only";
import { followedMatchWhere } from "@/server/services/scope";
import { cacheLife, cacheTag } from "next/cache";
import { LAB_TAG } from "@/server/cache";
import { db } from "@/server/db";
import { activeEngineStatus } from "@/server/agents/engines";
import { AGENTS } from "@/server/agents/definitions";
import { reapOrphanDebates } from "@/server/agents/orchestrator";
import { ACTIVE_PROVIDER_ID } from "@/server/data-sources/registry";
import { agentRecord, tierRecord } from "@/features/ai-room/lab-record";
import { labScore } from "@/features/ai-room/lab-score";
import { legPick } from "@/features/bankroll/combo";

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
  const [agents, debates, options, engine, scored] = await Promise.all([
    db.agent.findMany({
      orderBy: { order: "asc" },
      include: { _count: { select: { messages: true, analyses: true, suggestions: true } } },
    }),
    db.debate.findMany({
      where: debateWhere,
      orderBy: { createdAt: "desc" },
      take: 20,
      include: {
        match: { include: { homeTeam: true, awayTeam: true, competition: true } },
        messages: { orderBy: { createdAt: "asc" }, include: { replyTo: { select: { agentId: true, content: true } } } },
        suggestions: { orderBy: { createdAt: "asc" }, include: { bet: { select: { id: true } }, legs: { orderBy: { position: "asc" } } } },
        matchLinks: { orderBy: { ref: "asc" }, include: { match: { include: { homeTeam: true, awayTeam: true, competition: true } } } },
        parent: { select: { id: true, createdAt: true, verdict: true } },
        versions: { select: { id: true, createdAt: true, changeNote: true }, orderBy: { createdAt: "asc" } },
        newsUsed: { orderBy: { id: "asc" }, include: { article: { include: { source: { select: { name: true } } } } } },
        impactsFrom: { where: { status: "PENDING" }, orderBy: { createdAt: "desc" }, include: { article: { include: { source: { select: { name: true } } } } } },
      },
    }),
    // options du Lab des 30 derniers jours, pour le bilan « papier »
    db.suggestion.findMany({
      where: { risk: { not: null }, NOT: { risk: { startsWith: "LAB_" } }, createdAt: { gte: new Date(Date.now() - 30 * 86400_000) } },
      select: { risk: true, odds: true, result: true, createdAt: true, support: true, legs: { orderBy: { position: "asc" }, select: { odds: true, closingOdds: true, result: true } } },
    }),
    getEngineStatus(),
    // pronos réglés de l'année, pour la justesse et le niveau de preuve
    db.suggestionLeg.findMany({
      where: { result: { in: ["WON", "LOST"] }, suggestion: { risk: { not: null }, NOT: { risk: { startsWith: "LAB_" } }, createdAt: { gte: new Date(Date.now() - 365 * 86400_000) } } },
      select: { matchId: true, market: true, selection: true, odds: true, result: true, estimatedProbability: true, marketProb: true, modelProb: true, closingOdds: true, suggestion: { select: { createdAt: true, support: true } } },
    }),
  ]);
  const now = new Date();
  const record = {
    d7: tierRecord(options, now, 7),
    d30: tierRecord(options, now, 30),
    agents: agentRecord(options, now, 30),
    score: labScore(scored.map(({ suggestion, ...l }) => ({ ...l, createdAt: suggestion.createdAt, unpriced: /"unpriced":true/.test(suggestion.support ?? "") }))),
  };
  // noms et couleurs de l'équipe (Atlas, Scout, Vector, Ghost, Oracle) : la définition prime sur une base plus ancienne
  const cast = agents.map((a) => {
    const def = AGENTS.find((d) => d.id === a.id);
    return def ? { ...a, name: def.name, specialty: def.specialty, accent: def.accent } : a;
  });
  return { agents: cast, debates, engine, record };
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

/** Matchs proposés dans « Analyser un match » : à venir sous 48 h, avec des cotes ; idées de pari = marchés cotés. */
export async function getAnalyzableMatches(now = new Date()) {
  const rows = await db.match.findMany({
    where: { source: ACTIVE_PROVIDER_ID, ...followedMatchWhere(), status: "SCHEDULED", kickoff: { gt: new Date(now.getTime() + 10 * 60_000), lt: new Date(now.getTime() + 48 * 3600_000) }, odds: { some: {} } },
    include: { homeTeam: { select: { name: true } }, awayTeam: { select: { name: true } }, competition: { select: { name: true } }, odds: { select: { market: true, selection: true, price: true, bookmaker: true } } },
    orderBy: { kickoff: "asc" },
    take: 60,
  });
  const ORDER = ["1X2", "Double chance", "Les deux équipes marquent"];
  const rank = (m: string) => (ORDER.includes(m) ? ORDER.indexOf(m) : m.startsWith("Plus/Moins") ? 3 : 4);
  return rows.map((m) => {
    const label = `${m.homeTeam.name} – ${m.awayTeam.name}`;
    const scorers = m.odds.filter((o) => o.market === "Buteur").sort((a, b) => a.price - b.price).slice(0, 6);
    const ideas = [...m.odds.filter((o) => o.market !== "Buteur"), ...scorers]
      .sort((a, b) => rank(a.market) - rank(b.market) || a.market.localeCompare(b.market))
      .map((o) => ({ value: `${o.market}|${o.selection}`, label: `${legPick(label, o.market, o.selection)} · ${o.price.toFixed(2).replace(".", ",")}${/\(UK\)\s*$/.test(o.bookmaker) ? " (UK, non jouable en France)" : ""}` }));
    return { id: m.id, label, competition: m.competition.name, kickoff: m.kickoff.toISOString(), ideas };
  });
}
