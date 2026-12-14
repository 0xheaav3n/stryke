"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/server/auth/guard";
import { db } from "@/server/db";
import { BILAN_SEEN_KEY } from "@/server/services/home";

/** Ferme la carte « Bilan » de l'accueil : elle réapparaîtra au prochain pari réglé. */
export async function dismissBilanAction() {
  await requireAuth();
  const value = new Date().toISOString();
  await db.appState.upsert({ where: { key: BILAN_SEEN_KEY }, create: { key: BILAN_SEEN_KEY, value }, update: { value } });
  revalidatePath("/");
}
