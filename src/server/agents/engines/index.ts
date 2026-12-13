import "server-only";
import type { AgentEngine, EngineStatus } from "../types";
import { GROQ_MODEL, groqEngine, groqStatus } from "./groq";
import { OLLAMA_MODEL, ollamaEngine, ollamaStatus } from "./ollama";

/**
 * Moteur IA actif : Groq si GROQ_API_KEY est défini (hébergement en ligne), sinon Ollama (IA locale).
 * LLM_PROVIDER=ollama ou LLM_PROVIDER=groq force le choix.
 */
export type EngineId = "GROQ" | "OLLAMA";

export function activeEngineId(): EngineId {
  const forced = process.env.LLM_PROVIDER?.trim().toLowerCase();
  if (forced === "ollama") return "OLLAMA";
  if (forced === "groq") return "GROQ";
  return process.env.GROQ_API_KEY?.trim() ? "GROQ" : "OLLAMA";
}

export function activeEngine(): { id: EngineId; model: string; engine: AgentEngine } {
  return activeEngineId() === "GROQ" ? { id: "GROQ", model: GROQ_MODEL, engine: groqEngine } : { id: "OLLAMA", model: OLLAMA_MODEL, engine: ollamaEngine };
}

export function activeEngineStatus(): Promise<EngineStatus> {
  return activeEngineId() === "GROQ" ? groqStatus() : ollamaStatus();
}
