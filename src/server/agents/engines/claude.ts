import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { AgentEngine, EngineStatus } from "../types";
import { EngineError, EngineParseError, EngineRateLimitError } from "./errors";
import { strictSchema } from "./groq";

/**
 * Moteur Claude (Anthropic) : SDK officiel, réponse JSON contrainte par un schéma (structured outputs).
 * La clé reste côté serveur (ANTHROPIC_API_KEY), jamais envoyée au navigateur.
 * Réflexion adaptative toujours active sur Opus 5.5 : la profondeur se règle avec CLAUDE_EFFORT.
 * Si Claude décline une demande (refus de sécurité), l'API relance la même demande sur un autre modèle Claude
 * (bêta « server-side fallback », mode « default »).
 */
export const CLAUDE_MODEL = process.env.CLAUDE_MODEL?.trim() || "claude-opus-5-5";
const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
type Effort = (typeof EFFORTS)[number];
const envEffort = process.env.CLAUDE_EFFORT?.trim().toLowerCase() as Effort | undefined;
export const CLAUDE_EFFORT: Effort = envEffort && EFFORTS.includes(envEffort) ? envEffort : "medium";
const TIMEOUT_MS = Number(process.env.CLAUDE_TIMEOUT_SECONDS || 100) * 1000;
/** La réflexion compte dans max_tokens : on laisse de la marge au-delà de la réponse visible. */
const MIN_MAX_TOKENS = 16_000;

export const claudeKey = () => process.env.ANTHROPIC_API_KEY?.trim() || "";

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic({ apiKey: claudeKey(), maxRetries: 1 }));

export async function claudeStatus(): Promise<EngineStatus> {
  const ready = claudeKey().length > 0;
  return {
    mode: "CLAUDE",
    connected: ready,
    ready,
    model: CLAUDE_MODEL,
    models: [CLAUDE_MODEL],
    detail: ready
      ? `IA connectée · Claude (${CLAUDE_MODEL}, effort ${CLAUDE_EFFORT}).${process.env.GROQ_API_KEY?.trim() ? " Groq prend le relais si Claude est indisponible." : ""}`
      : "Clé Anthropic absente : ajoutez ANTHROPIC_API_KEY dans les variables d'environnement.",
  };
}

/** Délai demandé par l'API (en-tête retry-after), 20 s par défaut. */
function waitOf(e: InstanceType<typeof Anthropic.APIError>) {
  const s = Number(e.headers?.get?.("retry-after"));
  return Number.isFinite(s) && s > 0 ? Math.ceil(s) : 20;
}

export const claudeEngine: AgentEngine = {
  status: claudeStatus,
  async completeJson({ system, prompt, schema, light, maxTokens, timeoutMs }) {
    if (!claudeKey()) throw new EngineError("Clé Anthropic absente (ANTHROPIC_API_KEY).");
    let res: Anthropic.Beta.BetaMessage;
    try {
      res = await getClient().beta.messages.create(
        {
          model: CLAUDE_MODEL,
          max_tokens: Math.max(MIN_MAX_TOKENS, (maxTokens ?? 2000) * 4),
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          // consignes identiques d'un appel à l'autre : mises en cache (lecture facturée 20 fois moins cher)
          system: [{ type: "text", text: `${system}\nRéponds uniquement en français, au format JSON demandé.`, cache_control: { type: "ephemeral" } }],
          output_config: { effort: light ? "low" : CLAUDE_EFFORT, format: { type: "json_schema", schema: strictSchema(schema) as Record<string, unknown> } },
          messages: [{ role: "user", content: prompt }],
        },
        { timeout: Math.max(timeoutMs ?? 0, TIMEOUT_MS) },
      );
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) throw new EngineRateLimitError(waitOf(e), "Quota Claude atteint pour le moment.");
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError)
        throw new EngineError("Anthropic refuse la clé (ANTHROPIC_API_KEY invalide ou sans crédit).");
      if (e instanceof Anthropic.APIConnectionTimeoutError) throw new EngineError("Claude trop lent à répondre.");
      if (e instanceof Anthropic.APIError) throw new EngineError(`Claude a répondu HTTP ${e.status ?? "?"} : ${e.message.slice(0, 200)}`);
      throw new EngineError("Claude injoignable.");
    }
    served = res.model;
    if (res.stop_reason === "refusal") throw new EngineError("Claude a décliné cette demande.");
    if (res.stop_reason === "max_tokens") throw new EngineParseError("réponse coupée (trop longue)");
    const text = (res.content ?? []).flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    try {
      return JSON.parse(text);
    } catch {
      throw new EngineParseError("JSON invalide");
    }
  },
};

let served: string | null = null;
/** Modèle Claude qui a produit la dernière réponse (diagnostic). */
export const lastClaudeModel = () => served;
