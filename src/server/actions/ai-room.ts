"use server";

import { requireAuth } from "@/server/auth/guard";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { cancelDebate, startDebate, MAX_DEBATE_MATCHES } from "@/server/agents/orchestrator";

export interface StartDebateState {
  ok: boolean;
  message: string | null;
  debateId?: string;
}

const StartSchema = z.array(z.string().min(1).max(80)).min(1, "Choisissez au moins un match.").max(MAX_DEBATE_MATCHES, `${MAX_DEBATE_MATCHES} matchs maximum par débat.`);

/** Lance un débat Ollama sur les matchs choisis. Rien n'est enregistré dans la bankroll. */
export async function startDebateAction(_: StartDebateState, form: FormData): Promise<StartDebateState> {
  await requireAuth();
  const parsed = StartSchema.safeParse(form.getAll("matchId").map(String));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  const res = await startDebate(parsed.data);
  if (!res.ok) return { ok: false, message: res.error };
  revalidatePath("/", "layout");
  return { ok: true, message: "Débat lancé.", debateId: res.id };
}

export async function cancelDebateAction(form: FormData) {
  await requireAuth();
  const id = String(form.get("debateId") ?? "");
  if (id) await cancelDebate(id);
  revalidatePath("/", "layout");
}
