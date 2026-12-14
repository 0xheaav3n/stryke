import { z } from "zod";

/**
 * Contrat de données qu'un fournisseur doit respecter.
 * Tout ce qui arrive d'un fournisseur est validé ici avant d'être stocké :
 * une donnée invalide est rejetée, jamais "corrigée" en silence.
 */

export const MatchStatusSchema = z.enum(["SCHEDULED", "LIVE", "FINISHED", "POSTPONED", "CANCELLED"]);
export const SideSchema = z.enum(["HOME", "AWAY"]);

export const ProviderCompetitionSchema = z.object({
  ref: z.string().min(1),
  name: z.string().min(1),
  country: z.string().nullable(),
});

export const ProviderTeamSchema = z.object({
  ref: z.string().min(1),
  name: z.string().min(1),
  shortName: z.string().min(1).max(5),
  country: z.string().nullable(),
  /** Autres noms connus de la source (nom complet, abréviation) */
  aliases: z.array(z.string().min(1)).optional(),
  /** Écusson fourni par la source (https uniquement) */
  crest: z.string().url().startsWith("https://").max(300).nullable().optional(),
});

export const ProviderStatSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  home: z.number().finite().nonnegative(),
  away: z.number().finite().nonnegative(),
  unit: z.string().nullable(),
});

export const ProviderEventSchema = z.object({
  minute: z.number().int().min(0).max(130),
  type: z.enum(["GOAL", "YELLOW", "RED", "SUB", "PENALTY_MISS"]),
  side: SideSchema,
  player: z.string().min(1),
  detail: z.string().nullable(),
});

export const ProviderLineupPlayerSchema = z.object({
  side: SideSchema,
  name: z.string().min(1),
  number: z.number().int().min(1).max(99),
  position: z.enum(["GK", "DF", "MF", "FW"]),
  starter: z.boolean(),
});

export const ProviderOddsSchema = z.object({
  market: z.string().min(1),
  selection: z.string().min(1),
  price: z.number().finite().gt(1).lt(1000),
  bookmaker: z.string().min(1),
  avgPrice: z.number().finite().gt(1).lt(1000).nullable().optional(),
  winamax: z.number().finite().gt(1).lt(1000).nullable().optional(),
  betclic: z.number().finite().gt(1).lt(1000).nullable().optional(),
  books: z.number().int().positive().nullable().optional(),
});

export const ProviderStandingSchema = z.object({
  competitionRef: z.string().min(1),
  teamRef: z.string().min(1),
  position: z.number().int().positive(),
  played: z.number().int().nonnegative(),
  won: z.number().int().nonnegative(),
  draw: z.number().int().nonnegative(),
  lost: z.number().int().nonnegative(),
  goalsFor: z.number().int().nonnegative(),
  goalsAgainst: z.number().int().nonnegative(),
  points: z.number().int(),
  form: z.string().nullable(),
});

export const ProviderMatchSchema = z
  .object({
    ref: z.string().min(1),
    competitionRef: z.string().min(1),
    homeTeamRef: z.string().min(1),
    awayTeamRef: z.string().min(1),
    kickoff: z.date(),
    status: MatchStatusSchema,
    round: z.string().nullable(),
    venue: z.string().nullable(),
    homeScore: z.number().int().nonnegative().nullable(),
    awayScore: z.number().int().nonnegative().nullable(),
    stats: z.array(ProviderStatSchema),
    events: z.array(ProviderEventSchema),
    lineups: z.array(ProviderLineupPlayerSchema),
    /** null = cotes non rafraîchies lors de cette synchronisation : les cotes stockées sont conservées. */
    odds: z.array(ProviderOddsSchema).nullable(),
    /** Informations de direct telles que fournies par la source (rien n'est estimé). */
    live: z
      .object({
        phase: z.enum(["IN_PLAY", "PAUSED", "EXTRA_TIME", "PENALTY_SHOOTOUT"]).nullable(),
        minute: z.number().int().min(0).max(130).nullable(),
        injuryTime: z.number().int().min(0).max(30).nullable(),
        htHome: z.number().int().nonnegative().nullable(),
        htAway: z.number().int().nonnegative().nullable(),
        sourceUpdatedAt: z.date().nullable(),
      })
      .optional(),
  })
  .superRefine((m, ctx) => {
    if (m.homeTeamRef === m.awayTeamRef) {
      ctx.addIssue({ code: "custom", message: "Une équipe ne peut pas jouer contre elle-même" });
    }
    const hasScore = m.homeScore !== null && m.awayScore !== null;
    if (m.status === "FINISHED" && !hasScore) {
      ctx.addIssue({ code: "custom", message: "Match terminé sans score" });
    }
    if (m.status === "SCHEDULED" && (m.homeScore !== null || m.awayScore !== null)) {
      ctx.addIssue({ code: "custom", message: "Match à venir avec un score" });
    }
  });

export const ProviderSnapshotSchema = z.object({
  competitions: z.array(ProviderCompetitionSchema),
  teams: z.array(ProviderTeamSchema),
  matches: z.array(ProviderMatchSchema),
  standings: z.array(ProviderStandingSchema).optional(),
  /** Remarques de synchronisation à afficher (cotes conservées, crédits restants…). */
  notes: z.array(z.string()).optional(),
});

export type ProviderCompetition = z.infer<typeof ProviderCompetitionSchema>;
export type ProviderTeam = z.infer<typeof ProviderTeamSchema>;
export type ProviderMatch = z.infer<typeof ProviderMatchSchema>;
export type ProviderSnapshot = z.infer<typeof ProviderSnapshotSchema>;
