"use server";

import { requireAuth } from "@/server/auth/guard";
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { finishSync, isValidStep, planSync, runSyncStep, type StepResult, type SyncStep } from "@/server/data-sources/real/steps";

/**
 * Synchronisation par étapes : le navigateur enchaîne les étapes (une requête externe chacune).
 * Fonctionne en local comme sur un hébergement qui coupe les requêtes longues (Netlify).
 */
export async function startSyncAction(): Promise<{ ok: true; logId: number; steps: SyncStep[]; notes: string[] } | { ok: false; error: string }> {
  await requireAuth();
  try {
    const { steps, notes } = await planSync(db);
    const log = await db.syncLog.create({ data: { source: "real", startedAt: new Date() } });
    return { ok: true, logId: log.id, steps, notes };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function syncStepAction(step: SyncStep): Promise<StepResult> {
  await requireAuth();
  if (!isValidStep(step)) return { ok: false, error: "Étape de synchronisation invalide." };
  return runSyncStep(db, step);
}

export async function finishSyncAction(input: { logId: number; ok: boolean; matches: number; notes: string[] }) {
  await requireAuth();
  const settled = input.ok ? await finishSync(db) : 0;
  const notes = [...input.notes.map(String).slice(0, 40), settled ? `${settled} sélection(s) réglée(s) automatiquement.` : null].filter(Boolean).join(" ").slice(0, 2000);
  await db.syncLog.updateMany({
    where: { id: Math.floor(Number(input.logId)) || 0, finishedAt: null },
    data: { finishedAt: new Date(), ok: Boolean(input.ok), matches: Math.max(0, Math.floor(Number(input.matches) || 0)), message: notes || null },
  });
  revalidatePath("/", "layout");
  return { settled };
}
