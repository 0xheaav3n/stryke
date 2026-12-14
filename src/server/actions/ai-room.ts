"use server";

import { requireAuth } from "@/server/auth/guard";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { cancelDebate, ensureDailyAnalysis, startDailyAnalysis, startDebate, startMatchAnalysis, MAX_DEBATE_MATCHES, type DailyScope } from "@/server/agents/orchestrator";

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

/** Analyse du jour : les matchs sont choisis par l'application (période choisie par l'utilisateur). */
export async function startDailyAction(_: StartDebateState, form: FormData): Promise<StartDebateState> {
  await requireAuth();
  const raw = String(form.get("scope") ?? "today");
  const scope: DailyScope = raw === "tomorrow" || raw === "48h" || raw === "week" ? raw : "today";
  const reason = String(form.get("reason") ?? "").slice(0, 120) || null;
  const res = await startDailyAnalysis(scope, reason);
  if (!res.ok) return { ok: false, message: res.error };
  revalidatePath("/", "layout");
  return { ok: true, message: "Analyse lancée.", debateId: res.id };
}

/** Ouverture du Lab : lance le pronostic du jour s'il ne l'a pas encore été (une fois par jour). */
export async function ensureDailyAction(): Promise<{ started: boolean; reason: string | null }> {
  await requireAuth();
  const r = await ensureDailyAnalysis();
  if (r.started) revalidatePath("/lab");
  return { started: !!r.started, reason: r.reason };
}

/** « Analyser un match » : un match à venir, avec éventuellement l'idée de pari de l'utilisateur (marché|sélection). */
export async function startMatchAnalysisAction(_: StartDebateState, form: FormData): Promise<StartDebateState> {
  await requireAuth();
  const matchId = String(form.get("matchId") ?? "").slice(0, 80);
  if (!matchId) return { ok: false, message: "Choisissez un match." };
  const raw = String(form.get("idea") ?? "");
  const [market, selection] = raw.split("|");
  const idea = market && selection ? { market: market.slice(0, 60), selection: selection.slice(0, 80) } : null;
  const res = await startMatchAnalysis(matchId, idea, String(form.get("reason") ?? "").slice(0, 120) || null);
  if (!res.ok) return { ok: false, message: res.error };
  revalidatePath("/lab");
  return { ok: true, message: "Analyse lancée.", debateId: res.id };
}
