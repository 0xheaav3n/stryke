import "server-only";
import { db } from "@/server/db";
import { categoryWeight } from "./categories";
import { newsBriefSection, type BriefNews } from "./brief-text";

const DAY = 86_400_000;

/** Actualités rattachées aux matchs d'un débat, publiées avant `now` (7 derniers jours), triées par importance puis date. */
export async function newsForMatches(matchRefs: { ref: string; matchId: string }[], now: Date, limit = 12): Promise<BriefNews[]> {
  const links = await db.newsMatch.findMany({
    where: {
      matchId: { in: matchRefs.map((m) => m.matchId) },
      confidence: { gte: 0.6 },
      article: { OR: [{ publishedAt: { gte: new Date(now.getTime() - 7 * DAY), lte: now } }, { publishedAt: null, fetchedAt: { gte: new Date(now.getTime() - 7 * DAY) } }] },
    },
    include: { article: { include: { source: true, conflictsA: true, conflictsB: true } } },
  });
  const byArticle = new Map<string, BriefNews>();
  for (const l of links) {
    const a = l.article;
    const prev = byArticle.get(a.id);
    const ref = matchRefs.find((m) => m.matchId === l.matchId)!.ref;
    if (prev) {
      if (!prev.matchRefs.includes(ref)) prev.matchRefs.push(ref);
      continue;
    }
    byArticle.set(a.id, {
      articleId: a.id, ref: "", matchRefs: [ref], source: a.source.name, author: a.author, publishedAt: a.publishedAt, fetchedAt: a.fetchedAt,
      category: a.categoryId, level: a.confirmation, title: a.title, summary: a.summary, url: a.canonicalUrl, conflict: a.conflictsA.length + a.conflictsB.length > 0,
    });
  }
  return [...byArticle.values()]
    .sort((x, y) => categoryWeight(y.category) - categoryWeight(x.category) || (y.publishedAt ?? y.fetchedAt).getTime() - (x.publishedAt ?? x.fetchedAt).getTime())
    .slice(0, limit)
    .map((n, i) => ({ ...n, ref: `N${i + 1}` }));
}

/** État de la collecte, pour dire honnêtement aux agents si l'absence d'actualité signifie quelque chose. */
export async function collectionHealth() {
  const sources = await db.newsSource.findMany({ where: { enabled: true }, select: { name: true, lastSuccessAt: true } });
  const ok = sources.filter((s) => s.lastSuccessAt);
  const last = ok.reduce<Date | null>((m, s) => (!m || s.lastSuccessAt! > m ? s.lastSuccessAt! : m), null);
  return { enabled: sources.length, reachable: ok.length, lastSuccessAt: last };
}

/** Prépare la section ACTUALITÉS d'un débat et enregistre les actualités transmises (N1, N2…). */
export async function attachNewsToDebate(debateId: string, matchRefs: { ref: string; matchId: string }[], now: Date) {
  const [items, health] = await Promise.all([newsForMatches(matchRefs, now), collectionHealth()]);
  if (items.length) await db.newsAgentAnalysis.createMany({ data: items.map((n) => ({ debateId, articleId: n.articleId, ref: n.ref })) });
  return { items, text: newsBriefSection(items, health, now) };
}

/** Marque les actualités citées (N#) dans une intervention. */
export async function markCited(debateId: string, content: string) {
  const refs = [...new Set(content.match(/\bN\d{1,2}\b/g) ?? [])];
  if (refs.length) await db.newsAgentAnalysis.updateMany({ where: { debateId, ref: { in: refs } }, data: { cited: true } });
}
