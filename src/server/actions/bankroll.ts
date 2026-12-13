"use server";

import { requireAuth } from "@/server/auth/guard";
import { revalidatePath } from "next/cache";
import { BANKROLL_TAG, invalidateTag } from "@/server/cache";
import { db } from "@/server/db";
import { BetInputSchema, BetStatusUpdateSchema, LegStatusUpdateSchema, SettingsInputSchema, type LegInput } from "@/server/validation/bankroll";
import { resolveLegs, totalOdds } from "@/features/bankroll/combo";

export interface ActionState {
  ok: boolean;
  message: string | null;
  errors?: Record<string, string[] | undefined>;
  /** Valeurs saisies, renvoyées en cas d'erreur pour ne pas vider le formulaire. */
  values?: Record<string, string>;
}

function refresh() {
  invalidateTag(BANKROLL_TAG);
  revalidatePath("/", "layout");
}

/** Enregistre un pari fictif (simple ou combiné). Seule voie d'écriture : une validation explicite de l'utilisateur. */
export async function createBetAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireAuth();
  const raw = Object.fromEntries([...form.entries()].filter(([k, v]) => !k.startsWith("$") && typeof v === "string")) as Record<string, string>;
  const fail = (message: string, errors?: ActionState["errors"]): ActionState => ({ ok: false, message, errors, values: raw });
  const parsed = BetInputSchema.safeParse(raw);
  if (!parsed.success) {
    const flat = parsed.error.flatten();
    const legsError = flat.fieldErrors.legs?.[0] ?? parsed.error.issues.find((i) => i.path[0] === "legs")?.message;
    return fail(legsError ?? "Vérifiez les champs signalés.", flat.fieldErrors);
  }
  const input = parsed.data;
  try {
    // Les libellés des matchs connus viennent de la base, jamais du navigateur.
    const legs: LegInput[] = [];
    for (const l of input.legs) {
      if (l.matchId) {
        const m = await db.match.findUnique({ where: { id: l.matchId }, include: { homeTeam: true, awayTeam: true, competition: true } });
        if (!m) return fail("Un des matchs du bulletin est introuvable.");
        legs.push({ ...l, matchLabel: `${m.homeTeam.name} – ${m.awayTeam.name}`, competition: m.competition.name });
      } else {
        legs.push({ ...l, competition: l.competition || "Sans compétition" });
      }
    }
    if (input.agentId && !(await db.agent.findUnique({ where: { id: input.agentId } }))) return fail("Agent inconnu.");
    if (input.suggestionId) {
      const s = await db.suggestion.findUnique({ where: { id: input.suggestionId }, include: { bet: true } });
      if (!s) return fail("Suggestion introuvable.");
      if (s.bet) return fail("Cette suggestion a déjà été validée.");
    }

    const isCombo = legs.length > 1;
    const comps = [...new Set(legs.map((l) => l.competition))];
    await db.$transaction(async (tx) => {
      await tx.bet.create({
        data: {
          kind: isCombo ? "COMBO" : "SINGLE",
          matchId: isCombo ? null : legs[0].matchId,
          matchLabel: isCombo ? legs.map((l) => l.matchLabel.split(" – ")[0]).join(" · ") : legs[0].matchLabel,
          competition: comps.length === 1 ? comps[0] : "Multi-compétitions",
          market: isCombo ? `Combiné ×${legs.length}` : legs[0].market,
          selection: isCombo ? legs.map((l) => l.selection).join(" + ") : legs[0].selection,
          odds: totalOdds(legs),
          stake: input.stake,
          status: "PENDING",
          agentId: input.agentId,
          suggestionId: input.suggestionId,
          notes: input.notes,
          legs: {
            create: legs.map((l, i) => ({
              matchId: l.matchId,
              matchLabel: l.matchLabel,
              competition: l.competition,
              market: l.market,
              selection: l.selection,
              odds: l.odds,
              status: "PENDING",
              position: i,
            })),
          },
        },
      });
      if (input.suggestionId) await tx.suggestion.update({ where: { id: input.suggestionId }, data: { status: "ACCEPTED" } });
    });
    refresh();
    return { ok: true, message: isCombo ? `Combiné de ${legs.length} sélections enregistré.` : "Pari fictif enregistré." };
  } catch (e) {
    console.error(e);
    return fail("Erreur lors de l'enregistrement.");
  }
}

/** Recalcule le statut d'un pari à partir de ses sélections (sauf s'il est annulé). */
async function recomputeBet(betId: string) {
  const bet = await db.bet.findUnique({ where: { id: betId }, include: { legs: true } });
  if (!bet || bet.status === "CANCELLED") return;
  const r = resolveLegs(bet.legs);
  await db.bet.update({
    where: { id: betId },
    data: { status: r.status, settledOdds: r.effectiveOdds, settledAt: r.status === "PENDING" ? null : bet.settledAt ?? new Date() },
  });
}

/** Règle une sélection (gagnée, perdue, remboursée, en attente). */
export async function updateLegStatusAction(form: FormData) {
  await requireAuth();
  const parsed = LegStatusUpdateSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return;
  const leg = await db.betLeg.update({ where: { id: parsed.data.legId }, data: { status: parsed.data.status } }).catch(() => null);
  if (leg) await recomputeBet(leg.betId);
  refresh();
}

/** Statut global : pour un simple, règle aussi sa sélection ; « Annulé » s'applique au pari entier. */
export async function updateBetStatusAction(form: FormData) {
  await requireAuth();
  const parsed = BetStatusUpdateSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return;
  const { betId, status } = parsed.data;
  const bet = await db.bet.findUnique({ where: { id: betId }, include: { legs: true } });
  if (!bet) return;
  if (status === "CANCELLED") {
    await db.bet.update({ where: { id: betId }, data: { status, settledOdds: null, settledAt: new Date() } });
  } else if (bet.legs.length <= 1) {
    await db.betLeg.updateMany({ where: { betId }, data: { status } });
    if (bet.status === "CANCELLED") await db.bet.update({ where: { id: betId }, data: { status: "PENDING" } });
    await recomputeBet(betId);
  } else if (status === "PENDING" && bet.status === "CANCELLED") {
    await db.bet.update({ where: { id: betId }, data: { status: "PENDING", settledAt: null } });
    await recomputeBet(betId);
  }
  refresh();
}

export async function deleteBetAction(form: FormData) {
  await requireAuth();
  const id = String(form.get("betId") ?? "");
  if (!id) return;
  await db.bet.delete({ where: { id } }).catch(() => null);
  refresh();
}

export async function updateSettingsAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireAuth();
  const parsed = SettingsInputSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Valeur invalide" };
  await db.bankrollSettings.upsert({
    where: { id: 1 },
    create: { id: 1, initialCapital: parsed.data.initialCapital, configuredAt: new Date() },
    update: { initialCapital: parsed.data.initialCapital, configuredAt: new Date() },
  });
  refresh();
  return { ok: true, message: "Enregistré." };
}

export async function clearDemoBetsAction() {
  await requireAuth();
  await db.bet.deleteMany({ where: { isDemo: true } });
  refresh();
}
