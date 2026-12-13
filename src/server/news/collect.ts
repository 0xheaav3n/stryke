import "server-only";
import Parser from "rss-parser";
import { db } from "@/server/db";
import { allSources, intervals, type SourceConfig } from "./sources";
import { describeNetworkError } from "@/server/net/describe-error";
import { canonicalUrl, parseDate, plainText, shortExcerpt } from "./normalize";

/** Élément normalisé, quel que soit le fournisseur. */
export interface FeedItem {
  externalId: string;
  url: string;
  title: string;
  author: string | null;
  publishedAt: Date | null;
  excerpt: string | null;
  mediaType: "ARTICLE" | "VIDEO" | "SOCIAL";
}

class FetchError extends Error {
  constructor(message: string, readonly status: number | null) {
    super(message);
  }
}

const UA = "Stryke/1.0 (lecteur de flux personnel, usage privé)";
const parser = new Parser({ customFields: { item: [["media:group", "mediaGroup"], ["yt:videoId", "videoId"], ["dc:creator", "dcCreator"]] } });

/** Requête HTTP avec délai maximal et un nouvel essai (erreur réseau, 429, 5xx). */
async function request(url: string, headers: Record<string, string>): Promise<Response> {
  let last: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { headers: { "user-agent": UA, ...headers }, signal: AbortSignal.timeout(15_000), cache: "no-store", redirect: "follow" });
      if (res.status === 429 || res.status >= 500) {
        last = new FetchError(`HTTP ${res.status}`, res.status);
        const wait = Math.min(30, Number(res.headers.get("retry-after")) || 2);
        if (attempt === 0) await new Promise((r) => setTimeout(r, wait * 1000));
        continue;
      }
      return res;
    } catch (e) {
      last = e;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 2000));
    }
  }
  if (last instanceof FetchError) throw last;
  throw new FetchError(`source injoignable : ${describeNetworkError(last)}`, null);
}

type ParsedItem = Parser.Item & { id?: string; author?: string; videoId?: string; dcCreator?: string; mediaGroup?: { "media:description"?: string[] } };

/** Convertit les éléments d'un flux RSS/Atom (pur, testable). */
export function itemsFromFeed(feed: { items: ParsedItem[] }, kind: SourceConfig["kind"], now = new Date()): FeedItem[] {
  const out: FeedItem[] = [];
  for (const it of feed.items ?? []) {
    const url = it.link ? canonicalUrl(it.link) : null;
    const title = plainText(it.title);
    if (!url || !title) continue;
    const ytDesc = it.mediaGroup?.["media:description"]?.[0];
    out.push({
      externalId: (it.videoId || it.guid || it.id || url).toString().slice(0, 300),
      url,
      title: title.slice(0, 300),
      author: plainText(it.creator || it.dcCreator || it.author) || null,
      publishedAt: parseDate(it.isoDate || it.pubDate, now),
      excerpt: shortExcerpt(kind === "YOUTUBE_RSS" ? ytDesc : it.contentSnippet || it.summary || it.content),
      mediaType: kind === "YOUTUBE_RSS" ? "VIDEO" : "ARTICLE",
    });
  }
  return out;
}

async function fetchRss(src: { url: string; etag: string | null; lastModified: string | null }, kind: SourceConfig["kind"]) {
  const headers: Record<string, string> = { accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5" };
  if (src.etag) headers["if-none-match"] = src.etag;
  if (src.lastModified) headers["if-modified-since"] = src.lastModified;
  const res = await request(src.url, headers);
  if (res.status === 304) return { status: 304, items: [] as FeedItem[], etag: src.etag, lastModified: src.lastModified };
  if (!res.ok) throw new FetchError(`HTTP ${res.status}`, res.status);
  const xml = await res.text();
  let feed: { items: ParsedItem[] };
  try {
    feed = await parser.parseString(xml);
  } catch (e) {
    throw new FetchError(`flux illisible (${e instanceof Error ? e.message.slice(0, 80) : "format inconnu"})`, res.status);
  }
  return { status: res.status, items: itemsFromFeed(feed, kind), etag: res.headers.get("etag"), lastModified: res.headers.get("last-modified") };
}

async function fetchYoutubeApi(channelId: string) {
  const key = process.env.YOUTUBE_API_KEY!;
  const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&channelId=${encodeURIComponent(channelId)}&order=date&type=video&maxResults=15&key=${encodeURIComponent(key)}`;
  const res = await request(url, { accept: "application/json" });
  if (!res.ok) throw new FetchError(`YouTube Data API HTTP ${res.status}`, res.status);
  const data = (await res.json()) as { items?: { id?: { videoId?: string }; snippet?: { title?: string; description?: string; publishedAt?: string; channelTitle?: string } }[] };
  const items: FeedItem[] = (data.items ?? []).flatMap((it) => {
    const id = it.id?.videoId;
    const title = plainText(it.snippet?.title);
    if (!id || !title) return [];
    return [{ externalId: id, url: `https://www.youtube.com/watch?v=${id}`, title, author: it.snippet?.channelTitle ?? null, publishedAt: parseDate(it.snippet?.publishedAt), excerpt: shortExcerpt(it.snippet?.description), mediaType: "VIDEO" as const }];
  });
  return { status: res.status, items, etag: null, lastModified: null };
}

async function fetchX(username: string) {
  const auth = { authorization: `Bearer ${process.env.X_BEARER_TOKEN}`, accept: "application/json" };
  const u = await request(`https://api.x.com/2/users/by/username/${encodeURIComponent(username)}`, auth);
  if (!u.ok) throw new FetchError(`API X HTTP ${u.status}`, u.status);
  const user = (await u.json()) as { data?: { id: string; name: string } };
  if (!user.data) throw new FetchError("compte X introuvable", u.status);
  const res = await request(`https://api.x.com/2/users/${user.data.id}/tweets?max_results=10&tweet.fields=created_at&exclude=retweets,replies`, auth);
  if (!res.ok) throw new FetchError(`API X HTTP ${res.status}`, res.status);
  const data = (await res.json()) as { data?: { id: string; text: string; created_at?: string }[] };
  const items: FeedItem[] = (data.data ?? []).map((t) => {
    const text = plainText(t.text);
    return { externalId: t.id, url: `https://x.com/${username}/status/${t.id}`, title: text.length > 140 ? `${text.slice(0, 139)}…` : text, author: user.data!.name, publishedAt: parseDate(t.created_at), excerpt: shortExcerpt(text), mediaType: "SOCIAL" as const };
  });
  return { status: res.status, items, etag: null, lastModified: null };
}

/** Enregistre les sources configurées (les compteurs de santé existants sont conservés). */
export async function syncSourceConfig() {
  const iv = intervals();
  const existing = new Map((await db.newsSource.findMany({ select: { id: true, userEdited: true, userDisabled: true } })).map((s) => [s.id, s]));
  for (const s of allSources()) {
    const missingKey = !!s.requiresEnv && !process.env[s.requiresEnv];
    const prev = existing.get(s.id);
    const data = {
      name: s.name, kind: s.kind, homepage: s.homepage, language: s.language, publisher: s.publisher,
      notes: s.notes ?? null, intervalMinutes: iv[s.kind], enabled: !missingKey && !prev?.userDisabled,
      // Adresse et niveau modifiés depuis l'application : conservés
      ...(prev?.userEdited ? {} : { url: s.url, tier: s.tier }),
    };
    await db.newsSource.upsert({
      where: { id: s.id },
      create: { id: s.id, ...data, url: s.url, tier: s.tier, status: missingKey ? "DISABLED" : "NEVER" },
      update: { ...data, ...(missingKey ? { status: "DISABLED" } : {}) },
    });
  }
  // Sources ajoutées par l'utilisateur : fréquence selon leur type, état selon son choix
  for (const c of await db.newsSource.findMany({ where: { custom: true } })) {
    await db.newsSource.update({ where: { id: c.id }, data: { intervalMinutes: iv[c.kind as keyof typeof iv] ?? iv.RSS, enabled: !c.userDisabled } });
  }
}

export interface CollectResult {
  sourceId: string;
  ok: boolean;
  inserted: string[];
  duplicates: number;
  fetched: number;
  error?: string;
}

/** Collecte une source : requête conditionnelle, dédoublonnage, statut de santé et journal. */
export async function collectSource(sourceId: string, now = new Date()): Promise<CollectResult> {
  const src = await db.newsSource.findUniqueOrThrow({ where: { id: sourceId } });
  const log = await db.newsCollectionLog.create({ data: { sourceId, startedAt: now } });
  try {
    const r =
      src.kind === "YOUTUBE_API" ? await fetchYoutubeApi(src.url)
      : src.kind === "X_API" ? await fetchX(src.url)
      : await fetchRss(src, src.kind as SourceConfig["kind"]);

    const urls = r.items.map((i) => i.url);
    const known = new Set((await db.newsArticle.findMany({ where: { canonicalUrl: { in: urls } }, select: { canonicalUrl: true } })).map((a) => a.canonicalUrl));
    const inserted: string[] = [];
    let duplicates = 0;
    for (const it of r.items) {
      if (known.has(it.url)) {
        duplicates++;
        continue;
      }
      try {
        const a = await db.newsArticle.create({
          data: {
            sourceId, externalId: it.externalId, canonicalUrl: it.url, title: it.title, author: it.author, publishedAt: it.publishedAt, fetchedAt: now,
            excerpt: it.excerpt, summary: it.excerpt, summaryBy: it.excerpt ? "FEED" : null, mediaType: it.mediaType, language: src.language,
          },
        });
        inserted.push(a.id);
        known.add(it.url);
      } catch {
        duplicates++; // même identifiant déjà connu chez cette source
      }
    }
    const newest = r.items.reduce<Date | null>((m, i) => (i.publishedAt && (!m || i.publishedAt > m) ? i.publishedAt : m), null);
    await db.newsSource.update({
      where: { id: sourceId },
      data: {
        status: "OK", lastAttemptAt: now, lastSuccessAt: now, lastError: null, consecutiveFailures: 0,
        nextAttemptAt: new Date(now.getTime() + src.intervalMinutes * 60_000),
        etag: r.etag ?? null, lastModified: r.lastModified ?? null,
        ...(newest && (!src.lastItemAt || newest > src.lastItemAt) ? { lastItemAt: newest } : {}),
      },
    });
    await db.newsCollectionLog.update({
      where: { id: log.id },
      data: { finishedAt: new Date(), ok: true, httpStatus: r.status, fetched: r.items.length, inserted: inserted.length, duplicates, notModified: r.status === 304 },
    });
    return { sourceId, ok: true, inserted, duplicates, fetched: r.items.length };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    const failures = src.consecutiveFailures + 1;
    const backoff = Math.min(60, src.intervalMinutes * 2 ** Math.min(failures, 4));
    await db.newsSource.update({ where: { id: sourceId }, data: { status: "ERROR", lastAttemptAt: now, lastError: error, consecutiveFailures: failures, nextAttemptAt: new Date(now.getTime() + backoff * 60_000) } });
    await db.newsCollectionLog.update({ where: { id: log.id }, data: { finishedAt: new Date(), ok: false, httpStatus: e instanceof FetchError ? e.status : null, error } });
    return { sourceId, ok: false, inserted: [], duplicates: 0, fetched: 0, error };
  }
}
