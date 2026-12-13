"use server";

import { requireAuth } from "@/server/auth/guard";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/server/db";
import { runCycle, startNewsScheduler } from "@/server/news/scheduler";
import { enrichPending } from "@/server/news/enrich";
import { dismissImpact, relaunchAnalysis } from "@/server/news/impact";

const Id = z.string().min(1).max(60);

export async function toggleSaveArticleAction(form: FormData) {
  await requireAuth();
  const id = Id.parse(form.get("articleId"));
  const a = await db.newsArticle.findUnique({ where: { id }, select: { savedAt: true } });
  if (!a) return;
  await db.newsArticle.update({ where: { id }, data: { savedAt: a.savedAt ? null : new Date() } });
  revalidatePath("/news");
}

/** Collecte immédiate de toutes les sources actives (ignore la fréquence, pas le délai après erreur côté source). */
export async function collectNowAction() {
  await requireAuth();
  await startNewsScheduler();
  const res = await runCycle({ force: true });
  revalidatePath("/", "layout");
  const ok = res.results.filter((r) => r.ok).length;
  return { ok, failed: res.results.length - ok, inserted: res.inserted };
}

export async function enrichNowAction() {
  await requireAuth();
  const res = await enrichPending(10);
  revalidatePath("/news");
  return res;
}

export async function relaunchAnalysisAction(form: FormData) {
  await requireAuth();
  const res = await relaunchAnalysis(Id.parse(form.get("debateId")));
  if (!res.ok) return redirect(`/lab?erreur=${encodeURIComponent(res.error)}`);
  revalidatePath("/", "layout");
  redirect("/lab");
}

export async function dismissImpactAction(form: FormData) {
  await requireAuth();
  await dismissImpact(z.coerce.number().int().parse(form.get("impactId")));
  revalidatePath("/", "layout");
}
