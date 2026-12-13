import { describeNetworkError } from "@/server/net/describe-error";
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

/** Moteur Ollama : /api/chat en flux, sortie contrainte par un schéma JSON. */
export const ollamaEngine: AgentEngine = {
  status: ollamaStatus,
  async completeJson({ system, prompt, schema, temperature = 0.4, attempt = 0 }) {
    // Budget fixe, à peine élargi au nouvel essai : une intervention fait au plus ~900 caractères. Doubler le budget
    // à chaque essai laissait un modèle qui s'emballe générer 2 000 tokens (≈ 8 min sur processeur) pour rien.
    const numPredict = Math.round(NUM_PREDICT * (attempt ? 1.3 : 1));
    let res: Response;
    try {
      // Réponse en flux : les premiers octets arrivent dès le début de la génération. Sans flux, Ollama ne répond
      // qu'une fois tout généré et Node coupe la requête au bout de 5 min d'attente (délai d'en-têtes par défaut).
      res = await fetch(`${OLLAMA_URL}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        body: JSON.stringify({
          model: OLLAMA_MODEL,
          stream: true,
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
      throw new EngineError(`Ollama injoignable ou trop lent (${describeNetworkError(e)}).`);
    }
    if (!res.ok || !res.body) throw new EngineError(`Ollama a répondu HTTP ${res.status} : ${(await res.text()).slice(0, 200)}`);

    let content = "";
    let doneReason: string | undefined;
    let degenerate = false;
    try {
      const decoder = new TextDecoder();
      let buffer = "";
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        buffer += decoder.decode(chunk, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line) continue;
          const part = JSON.parse(line) as { message?: { content?: string }; done?: boolean; done_reason?: string; error?: string };
          if (part.error) throw new EngineError(`Ollama : ${part.error}`);
          content += part.message?.content ?? "";
          if (part.done) doneReason = part.done_reason;
          // Sortie dégénérée (espaces ou retours à la ligne en boucle, travers connu de la sortie JSON contrainte) : on coupe.
          if (/\s{200,}$/.test(content)) degenerate = true;
        }
        if (degenerate) break; // sortir de la boucle annule le flux, Ollama arrête de générer

      }
    } catch (e) {
      if (e instanceof EngineError) throw e;
      throw new EngineError(`Réponse d'Ollama interrompue (${describeNetworkError(e)}).`);
    }
    if (degenerate) throw new EngineParseError("sortie dégénérée (espaces en boucle)");
    try {
      return JSON.parse(content);
    } catch {
      throw new EngineParseError(doneReason === "length" ? `réponse coupée à ${numPredict} tokens` : "JSON invalide");
    }
  },
};
