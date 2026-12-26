"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/server/auth/guard";
import { db } from "@/server/db";

/** Suit ou ne suit plus une équipe ou une ligue. */
export async function toggleFavoriteAction(kind: "TEAM" | "COMPETITION", refId: string): Promise<boolean> {
  await requireAuth();
  if ((kind !== "TEAM" && kind !== "COMPETITION") || !refId || refId.length > 120) return false;
  const key = { kind_refId: { kind, refId } };
  const had = await db.favorite.findUnique({ where: key });
  if (had) await db.favorite.delete({ where: key });
  else await db.favorite.create({ data: { kind, refId } });
  revalidatePath("/", "layout");
  return !had;
}
