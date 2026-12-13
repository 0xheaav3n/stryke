import "server-only";
import { db } from "@/server/db";
import { classifyByRules, NEWS_CATEGORIES, rumourMarker, categoryWeight } from "./categories";
import { linkTeams, type TeamNames } from "./linking";
import { confirmationLevel, contradicts, significantTokens, type AssessInput } from "./assess";

const DAY = 86_400_000;

/** Crée les catégories (idempotent). */
export async function ensureCategories() {
  for (const c of NEWS_CATEGORIES) {
    await db.newsCategory.upsert({ where: { id: c.id }, create: { id: c.id, label: c.label, weight: c.weight }, update: { label: c.label, weight: c.weight } });
  }
}

export async function loadTeamNames(): Promise<TeamNames[]> {
  const teams = await db.team.findMany({ where: { isDemo: false }, select: { id: true, name: true, shortName: true, aliases: true } });
  return teams.map((t) => ({ id: t.id, names: [t.name, t.shortName, ...(t.aliases ? t.aliases.split("|") : [])].filter(Boolean) }));
}

/** Classe par règles, rattache clubs et matchs (sans forcer d'association incertaine). */
export async function processArticle(articleId: string, teams: TeamNames[]) {
  const a = await db.newsArticle.findUniqueOrThrow({ where: { id: articleId } });
  const text = `${a.title} ${a.excerpt ?? ""}`;

  // Une classification IA déjà faite n'est pas écrasée par les règles.
  if (a.classifiedBy !== "OLLAMA") {
    const { category } = classifyByRules(a.title, a.excerpt);
    await db.newsArticle.update({ where: { id: a.id }, data: { categoryId: category, classifiedBy: "RULES", classifiedAt: new Date() } });
  }

  const hits = linkTeams(text, teams);
  await db.newsEntity.deleteMany({ where: { articleId: a.id, kind: "CLUB", extractedBy: "RULES" } });
  if (hits.length) {
    await db.newsEntity.createMany({ data: hits.map((h) => ({ articleId: a.id, kind: "CLUB", name: h.alias, teamId: h.teamId, extractedBy: "RULES", confidence: h.confidence })) });
  }

  // Rattachement aux matchs : les deux équipes citées → match entre elles dans la fenêtre ;
  // une seule → uniquement son prochain match après la publication.
  await db.newsMatch.deleteMany({ where: { articleId: a.id } });
  const at = a.publishedAt ?? a.fetchedAt;
  const ids = hits.map((h) => h.teamId);
  if (ids.length && ids.length <= 4) {
    const candidates = await db.match.findMany({
      where: { kickoff: { gte: new Date(at.getTime() - 2 * DAY), lte: new Date(at.getTime() + 10 * DAY) }, OR: [{ homeTeamId: { in: ids } }, { awayTeamId: { in: ids } }] },
      orderBy: { kickoff: "asc" },
      select: { id: true, homeTeamId: true, awayTeamId: true, kickoff: true },
    });
    const links = new Map<string, { confidence: number; reason: string }>();
    for (const m of candidates) {
      if (ids.includes(m.homeTeamId) && ids.includes(m.awayTeamId)) links.set(m.id, { confidence: 1, reason: "Les deux équipes sont citées" });
    }
    if (!links.size) {
      for (const teamId of ids) {
        const next = candidates.find((m) => (m.homeTeamId === teamId || m.awayTeamId === teamId) && m.kickoff.getTime() >= at.getTime() - 3 * 3_600_000);
        if (next) links.set(next.id, { confidence: 0.6, reason: "Une seule équipe citée : rattachée à son prochain match" });
      }
    }
    if (links.size) await db.newsMatch.createMany({ data: [...links].map(([matchId, l]) => ({ articleId: a.id, matchId, ...l })) });
  }
}

/**
 * Réévalue confirmation (A–E) et contradictions sur une fenêtre récente.
 * Chaque changement de niveau est historisé (NewsVerification).
 */
export async function reassess(now = new Date()) {
  const rows = await db.newsArticle.findMany({
    where: { OR: [{ publishedAt: { gte: new Date(now.getTime() - 10 * DAY) } }, { publishedAt: null, fetchedAt: { gte: new Date(now.getTime() - 10 * DAY) } }] },
    select: { id: true, title: true, excerpt: true, categoryId: true, confirmation: true, publishedAt: true, fetchedAt: true, source: { select: { publisher: true, tier: true } }, entities: { select: { teamId: true, name: true, kind: true } } },
  });
  const items: AssessInput[] = rows.map((r) => ({
    id: r.id,
    publisher: r.source.publisher,
    tier: r.source.tier,
    category: r.categoryId,
    teamIds: r.entities.flatMap((e) => (e.teamId ? [e.teamId] : [])),
    tokens: significantTokens(r.title, r.entities.filter((e) => e.kind === "CLUB").map((e) => e.name)),
    at: r.publishedAt ?? r.fetchedAt,
    rumour: rumourMarker(r.title, r.excerpt) !== null,
  }));

  // Contradictions
  const conflicted = new Set<string>();
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const [x, y] = items[i].id < items[j].id ? [items[i], items[j]] : [items[j], items[i]];
      if (!contradicts(x, y)) continue;
      conflicted.add(x.id).add(y.id);
      await db.newsConflict.upsert({
        where: { articleAId_articleBId: { articleAId: x.id, articleBId: y.id } },
        create: { articleAId: x.id, articleBId: y.id, description: `${x.publisher} et ${y.publisher} rapportent des informations opposées (${x.category} / ${y.category}) sur le même sujet` },
        update: {},
      });
    }
  }
  const stored = await db.newsConflict.findMany({ select: { articleAId: true, articleBId: true } });
  for (const c of stored) conflicted.add(c.articleAId).add(c.articleBId);

  let changed = 0;
  for (const it of items) {
    const prev = rows.find((r) => r.id === it.id)!.confirmation;
    const { level, reason } = confirmationLevel(it, items, conflicted.has(it.id), now);
    const hasHistory = prev !== "C" || (await db.newsVerification.count({ where: { articleId: it.id } })) > 0;
    if (level !== prev || !hasHistory) {
      await db.newsArticle.update({ where: { id: it.id }, data: { confirmation: level } });
      await db.newsVerification.create({ data: { articleId: it.id, level, reason } });
      changed++;
    }
  }
  return { assessed: items.length, changed, conflicts: conflicted.size };
}

/**
 * Information importante arrivée après une analyse close d'un match à venir :
 * crée un impact « à examiner ». L'analyse d'origine n'est jamais modifiée.
 */
export async function detectImpacts(articleIds: string[]) {
  let created = 0;
  for (const id of articleIds) {
    const a = await db.newsArticle.findUnique({ where: { id }, include: { matches: { include: { match: true } } } });
    if (!a || categoryWeight(a.categoryId) < 2 || !["A", "B", "C"].includes(a.confirmation)) continue;
    const at = a.publishedAt ?? a.fetchedAt;
    for (const link of a.matches) {
      if (link.confidence < 0.6 || !["SCHEDULED", "LIVE"].includes(link.match.status)) continue;
      const debates = await db.debate.findMany({
        where: { status: "CLOSED", createdAt: { lt: at }, versions: { none: {} }, OR: [{ matchId: link.matchId }, { matchLinks: { some: { matchId: link.matchId } } }] },
        select: { id: true },
      });
      for (const d of debates) {
        const used = await db.newsAgentAnalysis.count({ where: { debateId: d.id, articleId: a.id } });
        if (used) continue;
        try {
          await db.newsDecisionImpact.create({ data: { matchId: link.matchId, articleId: a.id, previousDebateId: d.id, reason: `Nouvelle information (${a.categoryId}) publiée après l'analyse` } });
          created++;
        } catch {
          /* déjà enregistré */
        }
      }
    }
  }
  return created;
}
