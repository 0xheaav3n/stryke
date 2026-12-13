import "server-only";
import Parser from "rss-parser";
import { describeNetworkError } from "@/server/net/describe-error";
import { findFeedLinks, normalizeInputUrl } from "./discover-html";

const UA = "Stryke/1.0 (lecteur de flux personnel, usage privé)";
const parser = new Parser();

export type DiscoverResult =
  | { ok: true; feedUrl: string; title: string; items: number; latest: Date | null; kind: "RSS" | "YOUTUBE_RSS" }
  | { ok: false; error: string };

async function get(url: string) {
  return fetch(url, { headers: { "user-agent": UA, accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8" }, signal: AbortSignal.timeout(15_000), redirect: "follow", cache: "no-store" });
}

type Attempt = DiscoverResult | { ok: false; error: string; html: string };

async function tryFeed(url: string): Promise<Attempt> {
  let res: Response;
  try {
    res = await get(url);
  } catch (e) {
    return { ok: false, error: `${new URL(url).hostname} : ${describeNetworkError(e)}` };
  }
  if (!res.ok) return { ok: false, error: `${new URL(url).hostname} a répondu HTTP ${res.status}` };
  const body = await res.text();
  try {
    const feed = await parser.parseString(body);
    const items = (feed.items ?? []).filter((i) => i.link && i.title);
    if (!items.length) return { ok: false, error: "flux lisible mais vide : aucun article avec titre et lien" };
    const dates = items.map((i) => (i.isoDate ? new Date(i.isoDate) : null)).filter((d): d is Date => !!d && !Number.isNaN(d.getTime()));
    const latest = dates.length ? new Date(Math.max(...dates.map((d) => d.getTime()))) : null;
    const host = new URL(res.url || url).hostname;
    return { ok: true, feedUrl: res.url || url, title: (feed.title ?? host).trim().slice(0, 80), items: items.length, latest, kind: /(^|\.)youtube\.com$/.test(host) ? "YOUTUBE_RSS" : "RSS" };
  } catch {
    return { ok: false, error: `${url} n'est pas un flux lisible`, html: body.slice(0, 400_000) };
  }
}

/**
 * Trouve et vérifie un flux à partir d'une adresse de flux ou de site.
 * Rien n'est supposé : le flux n'est accepté que s'il répond réellement et contient des articles.
 */
export async function discoverFeed(input: string): Promise<DiscoverResult> {
  const url = normalizeInputUrl(input);
  if (!url) return { ok: false, error: "adresse invalide (https://… attendu)" };
  const direct = await tryFeed(url);
  if (direct.ok || !("html" in direct)) return direct;
  const candidates = findFeedLinks(direct.html, url);
  if (!candidates.length) return { ok: false, error: "aucun flux RSS/Atom annoncé par cette page ; donnez l'adresse du flux directement" };
  let error = "aucun flux exploitable";
  for (const c of candidates.slice(0, 3)) {
    const r = await tryFeed(c);
    if (r.ok) return r;
    error = r.error;
  }
  return { ok: false, error };
}
