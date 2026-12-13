import "server-only";
import { db } from "@/server/db";
import { collectSource, syncSourceConfig } from "./collect";
import { detectImpacts, ensureCategories, loadTeamNames, processArticle, reassess } from "./process";
import { enrichPending } from "./enrich";
import { invalidateNews } from "@/server/cache";

/**
 * Ordonnanceur en mémoire du serveur Next : un tick par minute, chaque source collectée selon sa fréquence
 * (nextAttemptAt), avec délai croissant après échec. Un seul cycle à la fois.
 */
const TICK_MS = 60_000;
const state = globalThis as unknown as { __strykeNews?: { timer: NodeJS.Timeout | null; running: boolean; startedAt: Date; lastTickAt: Date | null; lastError: string | null } };

export function schedulerInfo() {
  const s = state.__strykeNews;
  return s ? { running: s.timer !== null, startedAt: s.startedAt, lastTickAt: s.lastTickAt, lastError: s.lastError } : { running: false, startedAt: null, lastTickAt: null, lastError: null };
}

/** Un cycle : sources dues → traitement des nouveautés → réévaluation → impacts → enrichissement IA. */
export async function runCycle(opts: { force?: boolean; sourceIds?: string[] } = {}) {
  const now = new Date();
  const due = await db.newsSource.findMany({
    where: {
      enabled: true,
      ...(opts.sourceIds ? { id: { in: opts.sourceIds } } : {}),
      ...(opts.force ? {} : { OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] }),
    },
  });
  const results = [];
  for (const s of due) results.push(await collectSource(s.id, now));
  const inserted = results.flatMap((r) => r.inserted);
  if (inserted.length) {
    const teams = await loadTeamNames();
    for (const id of inserted) await processArticle(id, teams);
  }
  const assessment = inserted.length || opts.force ? await reassess(now) : null;
  const impacts = inserted.length ? await detectImpacts(inserted) : 0;
  return { results, inserted: inserted.length, assessment, impacts };
}

async function tick() {
  const s = state.__strykeNews!;
  if (s.running) return;
  s.running = true;
  try {
    await runCycle();
    await enrichPending();
    const { refreshDigest } = await import("./digest");
    if (await refreshDigest().catch(() => false)) invalidateNews();
    s.lastError = null;
  } catch (e) {
    s.lastError = e instanceof Error ? e.message : String(e);
    console.error("[actualités]", s.lastError);
  } finally {
    s.lastTickAt = new Date();
    s.running = false;
  }
}

export async function startNewsScheduler() {
  if (state.__strykeNews?.timer || process.env.NEWS_SCHEDULER === "off") return;
  state.__strykeNews = { timer: null, running: false, startedAt: new Date(), lastTickAt: null, lastError: null };
  await ensureCategories();
  await syncSourceConfig();
  state.__strykeNews.timer = setInterval(tick, TICK_MS);
  state.__strykeNews.timer.unref?.();
  setTimeout(tick, 5_000).unref?.();
}
