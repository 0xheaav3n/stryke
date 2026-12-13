"use server";

import { requireAuth } from "@/server/auth/guard";
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { getProvider } from "@/server/data-sources/registry";
import { defaultWindow, ingestFromProvider } from "@/server/data-sources/ingest";

/** Relance la synchronisation du fournisseur actif (DEMO pour l'instant). */
export async function syncProviderAction() {
  await requireAuth();
  const res = await ingestFromProvider(db, getProvider(), defaultWindow());
  revalidatePath("/", "layout");
  return res;
}
