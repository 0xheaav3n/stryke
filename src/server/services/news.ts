import "server-only";
import { db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";
import { sourceFreshness, contextImpact } from "@/server/news/status";
import { schedulerInfo } from "@/server/news/scheduler";
import { cacheLife, cacheTag } from "next/cache";
import { NEWS_TAG } from "@/server/cache";

export interface NewsFilters {
  q?: string;
  cat?: string;
  club?: string;
  comp?: string;
  media?: string; // id de source
  type?: string; // ARTICLE | VIDEO | SOCIAL
  period?: string; // 24h | 7d | 30d
  player?: string;
  saved?: boolean;
  cats?: string[]; // onglets thématiques
}

const PERIOD: Record<string, number> = { "24h": 1, "7d": 7, "30d": 30 };

/** Fil d'actualités (30 derniers éléments), mis en cache et invalidé à chaque nouvelle collecte ou action. */
export async function getNewsFeed(f: NewsFilters, now = new Date(), take = 30) {
  // tranche de 10 min pour les filtres de période : la clé de cache ne change pas à chaque milliseconde
  const bucket = new Date(Math.floor(now.getTime() / 600_000) * 600_000).toISOString();
  return newsFeedCached(f, bucket, take);
}

async function newsFeedCached(f: NewsFilters, bucketIso: string, take: number) {
  "use cache";
  cacheTag(NEWS_TAG);
  cacheLife({ stale: 30, revalidate: 600, expire: 3600 });
  const now = new Date(bucketIso);
  const and: Prisma.NewsArticleWhereInput[] = [];
  if (f.q) and.push({ OR: [{ title: { contains: f.q } }, { excerpt: { contains: f.q } }, { summary: { contains: f.q } }] });
  if (f.cat) and.push({ categoryId: f.cat });
  if (f.cats?.length) and.push({ categoryId: { in: f.cats } });
  if (f.club) and.push({ entities: { some: { teamId: f.club } } });
  if (f.comp) and.push({ OR: [{ matches: { some: { match: { competitionId: f.comp } } } }, { entities: { some: { team: { OR: [{ homeGames: { some: { competitionId: f.comp } } }] } } } }] });
  if (f.media) and.push({ sourceId: f.media });
  if (f.type) and.push({ mediaType: f.type === "MEDIA" ? { in: ["VIDEO", "SOCIAL"] } : f.type });
  if (f.player) and.push({ OR: [{ entities: { some: { kind: { in: ["PLAYER", "COACH"] }, name: { contains: f.player } } } }, { title: { contains: f.player } }] });
  if (f.saved) and.push({ savedAt: { not: null } });
  if (f.period && PERIOD[f.period]) {
    const since = new Date(now.getTime() - PERIOD[f.period] * 86_400_000);
    and.push({ OR: [{ publishedAt: { gte: since } }, { publishedAt: null, fetchedAt: { gte: since } }] });
  }
  return db.newsArticle.findMany({
    where: { AND: and },
    orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { fetchedAt: "desc" }],
    take,
    include: {
      source: { select: { id: true, name: true, notes: true } },
      category: true,
      entities: { include: { team: { select: { id: true, name: true, shortName: true } } } },
      matches: { include: { match: { include: { homeTeam: { select: { shortName: true } }, awayTeam: { select: { shortName: true } } } } } },
      conflictsA: { include: { articleB: { select: { title: true, canonicalUrl: true, source: { select: { name: true } } } } } },
      conflictsB: { include: { articleA: { select: { title: true, canonicalUrl: true, source: { select: { name: true } } } } } },
    },
  });
}
export type FeedArticle = Awaited<ReturnType<typeof newsFeedCached>>[number];

export async function getNewsFilterOptions() {
  const [sources, clubs, comps] = await Promise.all([
    db.newsSource.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.team.findMany({ where: { newsEntities: { some: {} } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.competition.findMany({ where: { isDemo: false }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return { sources, clubs, comps };
}

export async function getSourcesHealth(now = new Date()) {
  const sources = await db.newsSource.findMany({
    orderBy: [{ enabled: "desc" }, { name: "asc" }],
    include: { _count: { select: { articles: true } }, logs: { orderBy: { startedAt: "desc" }, take: 1 } },
  });
  return {
    scheduler: schedulerInfo(),
    sources: sources.map((s) => ({ ...s, freshness: sourceFreshness(s, now), lastLog: s.logs[0] ?? null })),
  };
}

/** Bloc « Actualité & contexte » d'un match. */
export async function getMatchNews(matchId: string, now = new Date()) {
  const [links, reachable] = await Promise.all([
    db.newsMatch.findMany({
      where: { matchId, confidence: { gte: 0.6 } },
      include: {
        article: {
          include: {
            source: { select: { name: true } },
            entities: { where: { kind: { in: ["PLAYER", "COACH"] } }, select: { name: true, kind: true } },
            conflictsA: { select: { description: true } },
            conflictsB: { select: { description: true } },
          },
        },
      },
    }),
    db.newsSource.count({ where: { lastSuccessAt: { not: null } } }),
  ]);
  const articles = links
    .map((l) => ({ ...l.article, linkConfidence: l.confidence, linkReason: l.reason }))
    .filter((a) => (a.publishedAt ?? a.fetchedAt) <= now)
    .sort((x, y) => (y.publishedAt ?? y.fetchedAt).getTime() - (x.publishedAt ?? x.fetchedAt).getTime());
  const recent = articles.filter((a) => now.getTime() - (a.publishedAt ?? a.fetchedAt).getTime() <= 7 * 86_400_000);
  const impact = contextImpact(
    recent.map((a) => ({ id: a.id, title: a.title, source: a.source.name, publishedAt: a.publishedAt, category: a.categoryId, level: a.confirmation })),
    reachable > 0,
  );
  const impacts = await db.newsDecisionImpact.findMany({ where: { matchId, status: "PENDING" }, select: { id: true, previousDebateId: true } });
  return { articles, impact, collectionWorks: reachable > 0, pendingImpacts: impacts };
}
