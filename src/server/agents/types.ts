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

export const VerdictSchema = z.enum(["OPPORTUNITY", "NO_OPPORTUNITY", "INCONCLUSIVE", "SUSPENDED"]);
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
  mode: "DEMO" | "OLLAMA" | "GROQ";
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
  completeJson(input: { system: string; prompt: string; schema: object; temperature?: number; attempt?: number }): Promise<unknown>;
}
