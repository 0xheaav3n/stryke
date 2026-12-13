"use server";

import { requireAuth } from "@/server/auth/guard";
import { revalidatePath } from "next/cache";
import { invalidateNews } from "@/server/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/server/db";
import { runCycle, startNewsScheduler } from "@/server/news/scheduler";
import { enrichPending } from "@/server/news/enrich";
import { dismissImpact, relaunchAnalysis } from "@/server/news/impact";
import { discoverFeed } from "@/server/news/discover";

const Id = z.string().min(1).max(60);

export async function toggleSaveArticleAction(form: FormData) {
  await requireAuth();
  const id = Id.parse(form.get("articleId"));
  const a = await db.newsArticle.findUnique({ where: { id }, select: { savedAt: true } });
  if (!a) return;
  await db.newsArticle.update({ where: { id }, data: { savedAt: a.savedAt ? null : new Date() } });
  invalidateNews();
  revalidatePath("/news");
}

/** Collecte immédiate de toutes les sources actives (ignore la fréquence, pas le délai après erreur côté source). */
export async function collectNowAction() {
  await requireAuth();
  await startNewsScheduler();
  const res = await runCycle({ force: true });
  invalidateNews();
  revalidatePath("/", "layout");
  const ok = res.results.filter((r) => r.ok).length;
  return { ok, failed: res.results.length - ok, inserted: res.inserted };
}

export async function enrichNowAction() {
  await requireAuth();
  const res = await enrichPending(10);
  invalidateNews();
  revalidatePath("/news");
  return res;
}

export async function relaunchAnalysisAction(form: FormData) {
  await requireAuth();
  const res = await relaunchAnalysis(Id.parse(form.get("debateId")));
  if (!res.ok) return redirect(`/lab?erreur=${encodeURIComponent(res.error)}`);
  invalidateNews();
  revalidatePath("/", "layout");
  redirect("/lab");
}

export async function dismissImpactAction(form: FormData) {
  await requireAuth();
  await dismissImpact(z.coerce.number().int().parse(form.get("impactId")));
  invalidateNews();
  revalidatePath("/", "layout");
}

/* ------------------------------------------------------------------ sources gérées par l'utilisateur */

export interface SourceFormState {
  ok: boolean;
  message: string | null;
}

const TierSchema = z.enum(["PRESS", "OFFICIAL", "JOURNALIST"]);
const TIER_LABEL = { PRESS: "média", OFFICIAL: "source officielle", JOURNALIST: "journaliste" } as const;

const slug = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

/** Ajoute une source après vérification réelle du flux (jamais d'adresse supposée). */
export async function addSourceAction(_: SourceFormState, form: FormData): Promise<SourceFormState> {
  await requireAuth();
  const tier = TierSchema.safeParse(form.get("tier"));
  const language = form.get("language") === "en" ? "en" : "fr";
  if (!tier.success) return { ok: false, message: "Type de source invalide." };
  const found = await discoverFeed(String(form.get("url") ?? ""));
  if (!found.ok) return { ok: false, message: `Source non ajoutée : ${found.error}.` };
  if (await db.newsSource.findFirst({ where: { url: found.feedUrl } })) return { ok: false, message: "Ce flux est déjà suivi." };
  const host = new URL(found.feedUrl).hostname.replace(/^www\./, "");
  const name = String(form.get("name") ?? "").trim().slice(0, 60) || found.title;
  const id = `user-${slug(host)}-${Date.now().toString(36)}`;
  await startNewsScheduler();
  await db.newsSource.create({
    data: {
      id, name, kind: found.kind, url: found.feedUrl, homepage: `https://${new URL(found.feedUrl).hostname}`, language, tier: tier.data,
      publisher: host, custom: true, intervalMinutes: found.kind === "YOUTUBE_RSS" ? 15 : 5, notes: `Ajoutée depuis l'application (${TIER_LABEL[tier.data]}).`,
    },
  });
  const res = await runCycle({ force: true, sourceIds: [id] });
  invalidateNews();
  revalidatePath("/news");
  return { ok: true, message: `« ${name} » ajoutée : ${found.items} élément(s) lus dans le flux, ${res.inserted} nouveau(x) enregistré(s).` };
}

/** Remplace l'adresse d'une source (ex. So Foot) après vérification réelle du nouveau flux. */
export async function replaceSourceUrlAction(_: SourceFormState, form: FormData): Promise<SourceFormState> {
  await requireAuth();
  const id = Id.parse(form.get("sourceId"));
  const found = await discoverFeed(String(form.get("url") ?? ""));
  if (!found.ok) return { ok: false, message: `Adresse non retenue : ${found.error}.` };
  await db.newsSource.update({
    where: { id },
    data: { url: found.feedUrl, kind: found.kind, userEdited: true, status: "NEVER", consecutiveFailures: 0, lastError: null, nextAttemptAt: null, etag: null, lastModified: null },
  });
  const res = await runCycle({ force: true, sourceIds: [id] });
  invalidateNews();
  revalidatePath("/news");
  return { ok: true, message: `Adresse vérifiée (${found.items} élément(s)) : ${res.inserted} nouveau(x) enregistré(s).` };
}

export async function toggleSourceAction(form: FormData) {
  await requireAuth();
  const id = Id.parse(form.get("sourceId"));
  const s = await db.newsSource.findUnique({ where: { id } });
  if (!s) return;
  if (s.status === "DISABLED" && !s.userDisabled) return; // clé manquante : rien à activer depuis l'application
  const disable = !s.userDisabled;
  await db.newsSource.update({ where: { id }, data: { userDisabled: disable, enabled: !disable, nextAttemptAt: null } });
  invalidateNews();
  revalidatePath("/news");
}

/** Supprime une source ajoutée par l'utilisateur (et ses éléments). Les sources par défaut ne peuvent qu'être désactivées. */
export async function deleteSourceAction(form: FormData) {
  await requireAuth();
  const id = Id.parse(form.get("sourceId"));
  await db.newsSource.deleteMany({ where: { id, custom: true } });
  invalidateNews();
  revalidatePath("/news");
}
