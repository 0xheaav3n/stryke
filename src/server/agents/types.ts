import { z } from "zod";
import { AGENT_IDS } from "./definitions";

/** Une vraie phrase, pas un nom de champ (« propose=false ») ni un fragment. */
const SpokenMessage = z
  .string()
  .trim()
  .min(25, "message trop court : écris 2 à 4 vraies phrases")
  .refine((m) => !/^[\s{"]*[a-zA-Z_]+\s*[=:]\s*\S+[\s}"]*$/.test(m), "message invalide : écris des phrases, pas un champ JSON");

export const STANCES = ["OPENING", "SUPPORT", "OBJECTION", "REVISION", "PROPOSAL", "MODERATION", "SYNTHESIS"] as const;
export type Stance = (typeof STANCES)[number];

export const VerdictSchema = z.enum(["OPPORTUNITY", "OPTIONS", "NO_OPPORTUNITY", "INCONCLUSIVE", "SUSPENDED"]);
export type Verdict = z.infer<typeof VerdictSchema>;

/* ------------------------------------------------------------------
 * Sorties attendues du modèle. Volontairement petites : un modèle local
 * doit pouvoir les respecter. Le format JSON est imposé à Ollama (format = schéma),
 * puis revalidé ici avec Zod. Les cotes ne sont JAMAIS demandées au modèle.
 * ------------------------------------------------------------------ */

const AgentEnum = z.enum(AGENT_IDS);

export const LegOutSchema = z.object({
  match: z.string(),
  market: z.string(),
  selection: z.string(),
  estimatedProbability: z.number().nullable().optional(),
});

/** Confiance 0–1 ; un pourcentage (ex. 70) est ramené à 0,70, toute autre valeur devient null. */
const Confidence = z.preprocess(
  (v) => (typeof v === "number" && v > 1 && v <= 100 ? v / 100 : v),
  z.number().min(0).max(1).nullable().optional().catch(null),
);

/** Intervention d'un agent. */
export const TurnOutSchema = z.object({
  message: SpokenMessage,
  // Champs secondaires tolérants : une valeur hors norme ne doit pas faire jeter toute l'intervention.
  replyTo: z.union([AgentEnum, z.literal("NONE")]).optional().default("NONE").catch("NONE"),
  confidence: Confidence,
  propose: z.boolean().optional().default(false),
  legs: z.array(LegOutSchema).optional().default([]),
  rationale: z.string().optional().default(""),
});
export type TurnOut = z.infer<typeof TurnOutSchema>;

/** Décision du Chairman en fin de tour. */
export const ChairOutSchema = z.object({
  decision: z.enum(["CONTINUE", "CONCLUDE"]),
  message: SpokenMessage,
  nextSpeakers: z.array(AgentEnum).optional().default([]),
  verdict: VerdictSchema.optional().default("INCONCLUSIVE"),
  retained: z.array(z.string()).optional().default([]),
});
export type ChairOut = z.infer<typeof ChairOutSchema>;

/* ------------------------------------------------------------------
 * Format court (analyse du jour) : un titre + 1 à 3 points concrets par intervention,
 * puis un « ticket » final du Chairman avec plusieurs options de pari à niveaux de risque différents.
 * ------------------------------------------------------------------ */

const Short = (max: number) => z.string().trim().min(3).transform((s) => (s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s));

export const ShortTurnSchema = z.object({
  headline: Short(140).refine((m) => !/^[\s{"]*[a-zA-Z_]+\s*[=:]\s*\S+[\s}"]*$/.test(m), "titre invalide"),
  points: z.array(Short(140)).max(4).default([]),
  confidence: Confidence,
  propose: z.boolean().optional().default(false),
  legs: z.array(LegOutSchema).optional().default([]),
});
export type ShortTurn = z.infer<typeof ShortTurnSchema>;

export const RISKS = ["PRUDENT", "EQUILIBRE", "AUDACIEUX"] as const;
export type Risk = (typeof RISKS)[number];

export const TicketSchema = z.object({
  headline: Short(200),
  options: z
    .array(
      z.object({
        risk: z.enum(RISKS).catch("EQUILIBRE"),
        title: Short(80),
        legs: z.array(LegOutSchema).min(1).max(5),
        reason: Short(220),
      }),
    )
    .min(1)
    .max(4),
});
export type Ticket = z.infer<typeof TicketSchema>;

const legJson = {
  type: "object",
  properties: {
    match: { type: "string", description: "Référence du match : M1, M2…" },
    market: { type: "string", maxLength: 80 },
    selection: { type: "string", maxLength: 80 },
    estimatedProbability: { type: "number", minimum: 0, maximum: 1 },
  },
  required: ["match", "market", "selection", "estimatedProbability"],
};

export function shortTurnJsonSchema(canPropose: boolean) {
  const properties: Record<string, unknown> = {
    headline: { type: "string", maxLength: 140, description: "Ton idée principale en une phrase courte (15 mots max)." },
    points: { type: "array", maxItems: 3, items: { type: "string", maxLength: 140 }, description: "1 à 3 points concrets et chiffrés (15 mots max chacun)." },
    confidence: { type: "number", minimum: 0, maximum: 1 },
  };
  const required = ["headline", "points", "confidence"];
  if (canPropose) {
    properties.propose = { type: "boolean" };
    properties.legs = { type: "array", maxItems: 5, items: legJson };
    required.push("propose", "legs");
  }
  return { type: "object", properties, required };
}

export const ticketJsonSchema = {
  type: "object",
  properties: {
    headline: { type: "string", maxLength: 200, description: "Conclusion en une phrase." },
    options: {
      type: "array",
      minItems: 3,
      maxItems: 3,
      items: {
        type: "object",
        properties: {
          risk: { type: "string", enum: [...RISKS] },
          title: { type: "string", maxLength: 80 },
          legs: { type: "array", minItems: 1, maxItems: 5, items: legJson },
          reason: { type: "string", maxLength: 220 },
        },
        required: ["risk", "title", "legs", "reason"],
      },
    },
  },
  required: ["headline", "options"],
};

const agentList = [...AGENT_IDS];

/** Longueur maximale d'une intervention imposée au modèle (≈ 4 phrases). */
export const MESSAGE_MAX = 700;

/** Schémas JSON passés à Ollama (`format`), alignés sur les schémas Zod ci-dessus. */
export function turnJsonSchema(canPropose: boolean) {
  const base: Record<string, unknown> = {
    // maxLength est appliqué par Ollama pendant la génération : la réponse ne peut plus s'emballer jusqu'à la coupure.
    message: { type: "string", maxLength: MESSAGE_MAX, description: "Ton intervention en français, 2 à 4 phrases, chiffres tirés du dossier uniquement." },
    replyTo: { type: "string", enum: [...agentList, "NONE"] },
    confidence: { type: "number", minimum: 0, maximum: 1 },
  };
  const required = ["message", "replyTo", "confidence"];
  if (canPropose) {
    base.propose = { type: "boolean" };
    base.legs = {
      type: "array",
      maxItems: 6,
      items: {
        type: "object",
        properties: {
          match: { type: "string", description: "Référence du match : M1, M2…" },
          market: { type: "string", maxLength: 80 },
          selection: { type: "string", maxLength: 80 },
          estimatedProbability: { type: "number", minimum: 0, maximum: 1 },
        },
        required: ["match", "market", "selection", "estimatedProbability"],
      },
    };
    base.rationale = { type: "string", maxLength: 500 };
    required.push("propose", "legs", "rationale");
  }
  return { type: "object", properties: base, required };
}

export const chairJsonSchema = {
  type: "object",
  properties: {
    decision: { type: "string", enum: ["CONTINUE", "CONCLUDE"] },
    message: { type: "string", maxLength: MESSAGE_MAX },
    nextSpeakers: { type: "array", items: { type: "string", enum: ["DATA_SCIENTIST", "SCOUT", "QUANT"] } },
    verdict: { type: "string", enum: ["OPPORTUNITY", "NO_OPPORTUNITY", "INCONCLUSIVE", "SUSPENDED"] },
    retained: { type: "array", items: { type: "string", description: "Référence d'une proposition sur la table : P1, P2…" } },
  },
  required: ["decision", "message", "nextSpeakers", "verdict", "retained"],
};

export interface EngineStatus {
  mode: "DEMO" | "OLLAMA" | "GROQ" | "CLAUDE";
  /** Le serveur Ollama répond. */
  connected: boolean;
  /** Le modèle configuré est installé : les débats peuvent être lancés. */
  ready: boolean;
  model: string | null;
  models: string[];
  detail: string;
}

/** Contrat d'un moteur IA : une complétion JSON contrainte par un schéma. */
export interface AgentEngine {
  status(): Promise<EngineStatus>;
  /** `light` : tâche simple (résumé d'actualité) confiée au modèle léger quand le moteur en a un. */
  /** `maxTokens` / `timeoutMs` : réponses longues (analyse de toute une journée). */
  completeJson(input: { system: string; prompt: string; schema: object; temperature?: number; attempt?: number; light?: boolean; maxTokens?: number; timeoutMs?: number }): Promise<unknown>;
}

/* ------------------------------------------------------------------
 * Lab v2 : les spécialistes votent sur les candidats C# calculés par l'application,
 * puis le Chairman commente les options construites à partir de ces votes. Aucune probabilité n'est demandée au modèle.
 * ------------------------------------------------------------------ */

/** ANNULER et REEVALUER : actions du Contrarian, acceptées seulement avec une preuve tirée du dossier. */
export const VOTES = ["POUR", "CONTRE", "VETO", "ANNULER", "REEVALUER"] as const;

export const VoteTurnSchema = z.object({
  headline: Short(140).refine((m) => !/^[\s{"]*[a-zA-Z_]+\s*[=:]\s*\S+[\s}"]*$/.test(m), "titre invalide"),
  points: z.array(Short(160)).max(4).default([]),
  votes: z
    .array(
      z.object({
        candidate: z.string().trim(),
        vote: z.enum(VOTES).catch("CONTRE"),
        reason: Short(160),
        evidence: z.string().trim().max(200).optional().catch(undefined),
        alternative: z.string().trim().max(20).optional().catch(undefined),
      }),
    )
    .max(10)
    .default([]),
});
export type VoteTurn = z.infer<typeof VoteTurnSchema>;

export function voteTurnJsonSchema(allowed: readonly (typeof VOTES)[number][]) {
  return {
    type: "object",
    properties: {
      headline: { type: "string", maxLength: 140, description: "Ton argument principal en une phrase simple (12 mots max), sans code ni sigle." },
      points: { type: "array", maxItems: 1, items: { type: "string", maxLength: 120 }, description: "Au plus un fait nouveau, en mots simples." },
      votes: {
        type: "array",
        maxItems: 8,
        items: {
          type: "object",
          properties: {
            candidate: { type: "string", description: "Référence d'un candidat de la table : C1, C2…" },
            vote: { type: "string", enum: [...allowed] },
            reason: { type: "string", maxLength: 110, description: "Pourquoi, en 10 mots max et en mots simples." },
            ...(allowed.includes("ANNULER") || allowed.includes("REEVALUER")
              ? {
                  evidence: { type: "string", maxLength: 160, description: "Pour ANNULER ou REEVALUER : le fait exact du dossier qui le prouve (chiffre du dossier ou actualité N#)." },
                  alternative: { type: "string", description: "Pour REEVALUER : la référence C# du pari du même match qui couvre mieux le scénario." },
                }
              : {}),
          },
          required: ["candidate", "vote", "reason"],
        },
      },
    },
    required: ["headline", "points", "votes"],
  };
}

export const ChairNotesSchema = z.object({
  headline: Short(200),
  notes: z.array(z.object({ option: z.string().trim(), text: Short(220) })).max(4).default([]),
});
export type ChairNotes = z.infer<typeof ChairNotesSchema>;

export const chairNotesJsonSchema = {
  type: "object",
  properties: {
    headline: { type: "string", maxLength: 200, description: "Ta conclusion en une phrase simple (15 mots max), sans code ni sigle : ce que tu joues en priorité et pourquoi." },
    notes: {
      type: "array",
      maxItems: 3,
      items: {
        type: "object",
        properties: {
          option: { type: "string", enum: ["PRUDENT", "EQUILIBRE", "AUDACIEUX"] },
          text: { type: "string", maxLength: 220, description: "Une phrase simple (15 mots max) : pourquoi y croire et le risque principal, sans code ni sigle." },
        },
        required: ["option", "text"],
      },
    },
  },
  required: ["headline", "notes"],
};
