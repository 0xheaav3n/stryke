import "server-only";
import type { AgentEngine, EngineStatus } from "../types";
import { CLAUDE_MODEL, claudeEngine, claudeKey, claudeStatus, lastClaudeModel } from "./claude";
import { EngineError, EngineParseError } from "./errors";
import { GROQ_MODEL, groqEngine, groqStatus, lastServedModel as lastGroqModel } from "./groq";
import { OLLAMA_MODEL, ollamaEngine, ollamaStatus } from "./ollama";

/**
 * Moteur IA actif : Claude si ANTHROPIC_API_KEY est défini, sinon Groq si GROQ_API_KEY est défini,
 * sinon Ollama (IA locale). LLM_PROVIDER=claude, groq ou ollama force le choix.
 * Avec Claude, Groq (s'il est configuré) prend le relais quand Claude est indisponible ou à court de quota,
 * et traite les tâches légères (résumés d'actualité) pour ne pas les payer au prix de Claude.
 */
export type EngineId = "CLAUDE" | "GROQ" | "OLLAMA";

const hasGroq = () => Boolean(process.env.GROQ_API_KEY?.trim());

export function activeEngineId(): EngineId {
  const forced = process.env.LLM_PROVIDER?.trim().toLowerCase();
  if (forced === "ollama") return "OLLAMA";
  if (forced === "groq") return "GROQ";
  if (forced === "claude" || forced === "anthropic") return "CLAUDE";
  if (claudeKey()) return "CLAUDE";
  return hasGroq() ? "GROQ" : "OLLAMA";
}

let lastFrom: "CLAUDE" | "GROQ" = "GROQ";

/** Claude d'abord ; Groq en secours sur panne, quota ou refus (une réponse mal formée, elle, est redemandée à Claude). */
const claudeWithRelay: AgentEngine = {
  status: claudeStatus,
  async completeJson(input) {
    if (input.light && hasGroq()) {
      lastFrom = "GROQ";
      return groqEngine.completeJson(input);
    }
    try {
      const out = await claudeEngine.completeJson(input);
      lastFrom = "CLAUDE";
      return out;
    } catch (e) {
      if (!hasGroq() || e instanceof EngineParseError || !(e instanceof EngineError)) throw e;
      console.warn(`[ia] Claude indisponible (${e.message}) : relais Groq.`);
      lastFrom = "GROQ";
      return groqEngine.completeJson(input);
    }
  },
};

export function activeEngine(): { id: EngineId; model: string; engine: AgentEngine } {
  switch (activeEngineId()) {
    case "CLAUDE":
      return { id: "CLAUDE", model: CLAUDE_MODEL, engine: claudeWithRelay };
    case "GROQ":
      return { id: "GROQ", model: GROQ_MODEL, engine: groqEngine };
    default:
      return { id: "OLLAMA", model: OLLAMA_MODEL, engine: ollamaEngine };
  }
}

export function activeEngineStatus(): Promise<EngineStatus> {
  const id = activeEngineId();
  return id === "CLAUDE" ? claudeStatus() : id === "GROQ" ? groqStatus() : ollamaStatus();
}

/** Modèle qui a produit la dernière réponse (diagnostic). */
export const lastServedModel = () => (activeEngineId() === "CLAUDE" && lastFrom === "CLAUDE" ? lastClaudeModel() : lastGroqModel());
