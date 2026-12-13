import { z } from "zod";
import { BET_STATUSES, isKnownMarket } from "@/features/bankroll/constants";
import { LEG_STATUSES, MAX_LEGS, MAX_TOTAL_ODDS, totalOdds } from "@/features/bankroll/combo";

const num = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `${label} requis`)
    .transform((s) => Number(s.replace(/\s/g, "").replace(",", ".")))
    .refine(Number.isFinite, `${label} invalide`);

const optionalText = z
  .string()
  .trim()
  .max(500)
  .optional()
  .transform((s) => (s ? s : null));

/** Une sélection du bulletin (simple ou élément d'un combiné). */
export const LegInputSchema = z.object({
  matchId: z.string().trim().max(120).nullable().optional().transform((v) => v || null),
  matchLabel: z.string().trim().max(120).default(""),
  competition: z.string().trim().max(80).default(""),
  market: z.string().refine(isKnownMarket, { error: "Marché inconnu" }),
  selection: z.string().trim().min(1, "Sélection requise").max(80),
  odds: z.number({ error: "Cote invalide" }).min(1.01, "Cote minimale 1,01").max(1000, "Cote maximale 1000"),
});
export type LegInput = z.infer<typeof LegInputSchema>;

export const BetInputSchema = z
  .object({
    legs: z
      .string()
      .transform((s, ctx) => {
        try {
          return JSON.parse(s) as unknown;
        } catch {
          ctx.addIssue({ code: "custom", message: "Bulletin illisible" });
          return z.NEVER;
        }
      })
      .pipe(z.array(LegInputSchema).min(1, "Ajoutez au moins une sélection").max(MAX_LEGS, `${MAX_LEGS} sélections maximum`)),
    stake: num("Mise").pipe(z.number().gt(0, "La mise doit être positive").max(1_000_000, "Mise trop élevée")),
    agentId: optionalText,
    suggestionId: optionalText,
    notes: optionalText,
  })
  .superRefine((v, ctx) => {
    if (totalOdds(v.legs) > MAX_TOTAL_ODDS) ctx.addIssue({ code: "custom", path: ["legs"], message: "Cote totale trop élevée" });
    const ids = v.legs.map((l) => l.matchId).filter(Boolean);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: "custom", path: ["legs"], message: "Deux sélections sur le même match : combiné corrélé refusé" });
    }
    v.legs.forEach((l, i) => {
      if (!l.matchId && !l.matchLabel) ctx.addIssue({ code: "custom", path: ["legs"], message: `Sélection ${i + 1} : match requis` });
    });
  });
export type BetInput = z.infer<typeof BetInputSchema>;

export const BetStatusUpdateSchema = z.object({
  betId: z.string().min(1),
  status: z.enum(BET_STATUSES),
});

export const LegStatusUpdateSchema = z.object({
  legId: z.string().min(1),
  status: z.enum(LEG_STATUSES as [string, ...string[]]),
});

export const SettingsInputSchema = z.object({
  initialCapital: num("Capital").pipe(z.number().gt(0, "Le capital doit être positif").max(100_000_000, "Capital trop élevé")),
});
