"use server";

import { isDuplicateOf } from "@/features/bankroll/duplicates";
import { requireAuth } from "@/server/auth/guard";
import { revalidatePath } from "next/cache";
import { BANKROLL_TAG, invalidateTag } from "@/server/cache";
import { db } from "@/server/db";
import { BetInputSchema, BetStatusUpdateSchema, LegStatusUpdateSchema, SettingsInputSchema, type LegInput } from "@/server/validation/bankroll";
import { resolveLegs, totalOdds } from "@/features/bankroll/combo";
import { parseTickets, teamMatches } from "@/features/bankroll/ticket-import";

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
  // annulé, ou clos par cashout : le résultat des sélections ne change plus le pari
  if (!bet || bet.status === "CANCELLED" || bet.notes?.startsWith("Cashout")) return;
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

/**
 * Importe des tickets joués chez un bookmaker (texte collé, voir parseTickets). Chaque sélection est rattachée au
 * match de la base quand les deux équipes correspondent, pour que le bilan du Lab reconnaisse un pronostic joué.
 * Un ticket déjà présent (même mise, même cote, mêmes sélections, à moins de 24 h) est ignoré.
 */
export async function importTicketsAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireAuth();
  const text = String(form.get("tickets") ?? "").slice(0, 20_000);
  const values = { tickets: text };
  const { tickets, errors } = parseTickets(text);
  if (errors.length) return { ok: false, message: errors.join("\n"), values };
  try {
    const times = tickets.map((t) => t.placedAt.getTime());
    const candidates = await db.match.findMany({
      where: { isDemo: false, kickoff: { gte: new Date(Math.min(...times) - 12 * 3600_000), lte: new Date(Math.max(...times) + 4 * 86400_000) } },
      select: {
        id: true,
        kickoff: true,
        homeTeam: { select: { name: true, shortName: true, aliases: true } },
        awayTeam: { select: { name: true, shortName: true, aliases: true } },
        competition: { select: { name: true } },
      },
    });
    const names = (t: { name: string; shortName: string; aliases: string | null }) => [t.name, t.shortName, ...(t.aliases?.split("|") ?? [])];
    const same = (ticketName: string, team: { name: string; shortName: string; aliases: string | null }) => names(team).some((n) => teamMatches(ticketName, n));
    let created = 0, skipped = 0, linked = 0, legsTotal = 0;
    for (const t of tickets) {
      // déjà là : même mise, même cote, mêmes sélections à moins de 24 h (quelle que soit l'heure saisie)
      const near = await db.bet.findMany({
        where: { isDemo: false, stake: t.stake, placedAt: { gte: new Date(t.placedAt.getTime() - 86400_000), lte: new Date(t.placedAt.getTime() + 86400_000) } },
        select: { stake: true, odds: true, market: true, selection: true, placedAt: true, status: true, legs: { select: { market: true, selection: true, odds: true } } },
      });
      if (isDuplicateOf({ stake: t.stake, odds: t.odds, market: t.legs[0]!.market, selection: t.legs[0]!.selection, placedAt: t.placedAt, legs: t.legs }, near)) {
        skipped++;
        continue;
      }
      const legs = t.legs.map((l) => {
        const at = t.placedAt.getTime();
        const found = candidates.filter((m) => m.kickoff.getTime() >= at - 12 * 3600_000 && m.kickoff.getTime() <= at + 4 * 86400_000 && same(l.home, m.homeTeam) && same(l.away, m.awayTeam));
        const m = found.length === 1 ? found[0]! : null;
        legsTotal++;
        if (m) linked++;
        return {
          matchId: m?.id ?? null,
          matchLabel: m ? `${m.homeTeam.name} – ${m.awayTeam.name}` : l.matchLabel,
          competition: m?.competition.name ?? "Compétition non suivie",
          market: l.market,
          selection: l.selection,
          odds: l.odds,
          status: l.status,
        };
      });
      const isCombo = legs.length > 1;
      const comps = [...new Set(legs.map((l) => l.competition))];
      await db.bet.create({
        data: {
          kind: isCombo ? "COMBO" : "SINGLE",
          matchId: isCombo ? null : legs[0]!.matchId,
          matchLabel: isCombo ? legs.map((l) => l.matchLabel.split(" – ")[0]).join(" · ") : legs[0]!.matchLabel,
          competition: comps.length === 1 ? comps[0]! : "Multi-compétitions",
          market: isCombo ? `Combiné ×${legs.length}` : legs[0]!.market,
          selection: isCombo ? legs.map((l) => l.selection).join(" + ") : legs[0]!.selection,
          odds: t.odds,
          stake: t.stake,
          status: t.status,
          settledOdds: t.settledOdds,
          bonus: t.bonus,
          freebet: t.freebet,
          notes: t.cashout ? `Cashout · ${t.payout!.toFixed(2).replace(".", ",")} € récupérés` : t.payout !== null ? `Ticket importé${t.freebet ? " · freebet" : ""} · gains affichés ${t.payout.toFixed(2).replace(".", ",")} €` : "Ticket importé",
          placedAt: t.placedAt,
          settledAt: t.status === "PENDING" ? null : t.placedAt,
          legs: { create: legs.map((l, i) => ({ ...l, position: i })) },
        },
      });
      created++;
    }
    refresh();
    const parts = [
      `${created} ticket${created > 1 ? "s" : ""} importé${created > 1 ? "s" : ""}`,
      skipped ? `${skipped} déjà présent${skipped > 1 ? "s" : ""}, ignoré${skipped > 1 ? "s" : ""}` : null,
      legsTotal ? `${linked} sélection${linked > 1 ? "s" : ""} sur ${legsTotal} rattachée${linked > 1 ? "s" : ""} à un match suivi` : null,
    ].filter(Boolean);
    return { ok: true, message: `${parts.join(" · ")}.` };
  } catch (e) {
    console.error(e);
    return { ok: false, message: "Erreur lors de l'import.", values };
  }
}
