import "server-only";
import type { AgentEngine, EngineStatus } from "../types";

export const OLLAMA_URL = (process.env.OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/$/, "");
export const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "qwen2.5:7b";
const NUM_CTX = Number(process.env.OLLAMA_NUM_CTX || 8192);
const TIMEOUT_MS = Number(process.env.OLLAMA_TIMEOUT_SECONDS || 600) * 1000;

export class EngineError extends Error {}
/** Réponse reçue mais inexploitable (JSON tronqué ou invalide) : l'appelant peut réessayer. */
export class EngineParseError extends EngineError {}

const NUM_PREDICT = Number(process.env.OLLAMA_NUM_PREDICT || 700);

/** "qwen2.5:7b" est installé si la liste contient "qwen2.5:7b" (ou "qwen2.5:latest" pour "qwen2.5"). */
const installed = (names: string[], model: string) => names.some((n) => n === model || n === `${model}:latest`);

export async function ollamaStatus(): Promise<EngineStatus> {
  try {
    const res = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(1500), cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { models?: { name: string }[] };
    const models = json.models?.map((m) => m.name) ?? [];
    const ready = installed(models, OLLAMA_MODEL);
    return {
      mode: "OLLAMA",
      connected: true,
      ready,
      model: OLLAMA_MODEL,
      models,
      detail: ready
        ? `Ollama connecté · modèle ${OLLAMA_MODEL}. Les agents génèrent leurs analyses en local.`
        : `Ollama répond mais le modèle ${OLLAMA_MODEL} n'est pas installé. Lancez : ollama pull ${OLLAMA_MODEL}${models.length ? ` (installés : ${models.join(", ")})` : ""}.`,
    };
  } catch {
    return { mode: "OLLAMA", connected: false, ready: false, model: OLLAMA_MODEL, models: [], detail: `Ollama injoignable sur ${OLLAMA_URL}. Lancez l'application Ollama, puis rechargez la page.` };
  }
}

/** Moteur Ollama : /api/chat, non streamé, sortie contrainte par un schéma JSON. */
export const ollamaEngine: AgentEngine = {
  status: ollamaStatus,
  async completeJson({ system, prompt, schema, temperature = 0.4, attempt = 0 }) {
    // Budget de tokens élargi à chaque nouvel essai (une réponse coupée = JSON invalide).
    const numPredict = NUM_PREDICT * (attempt + 1);
    let res: Response;
    try {
      res = await fetch(`${OLLAMA_URL}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        body: JSON.stringify({
          model: OLLAMA_MODEL,
          stream: false,
          format: schema,
          keep_alive: "15m",
          options: { temperature, num_ctx: NUM_CTX, num_predict: numPredict },
          messages: [
            { role: "system", content: system },
            { role: "user", content: prompt },
          ],
        }),
      });
    } catch (e) {
      throw new EngineError(`Ollama injoignable ou trop lent (${e instanceof Error ? e.message : e}).`);
    }
    if (!res.ok) throw new EngineError(`Ollama a répondu HTTP ${res.status} : ${(await res.text()).slice(0, 200)}`);
    const json = (await res.json()) as { message?: { content?: string }; done_reason?: string };
    const content = json.message?.content ?? "";
    try {
      return JSON.parse(content);
    } catch {
      throw new EngineParseError(
        json.done_reason === "length" ? `réponse coupée à ${numPredict} tokens` : "JSON invalide",
      );
    }
  },
};
