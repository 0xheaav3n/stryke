import "server-only";
import { EngineError, EngineParseError, EngineRateLimitError } from "./errors";
import { describeNetworkError } from "@/server/net/describe-error";

/**
 * Google Gemini (offre gratuite), utilisé comme relais dans la chaîne de modèles quand les quotas Groq sont atteints.
 * La clé reste côté serveur (GEMINI_API_KEY), jamais envoyée au navigateur.
 */
const BASE = "https://generativelanguage.googleapis.com/v1beta/models";
export const geminiKey = () => process.env.GEMINI_API_KEY?.trim() || "";

/** Quota du jour épuisé (distingué du quota par minute). */
export class GeminiDailyQuotaError extends EngineRateLimitError {}

export async function geminiRequest(
  model: string,
  { system, prompt, schema, temperature, timeoutMs, maxTokens = 4000 }: { system: string; prompt: string; schema: unknown; temperature: number; timeoutMs: number; maxTokens?: number },
) {
  let res: Response;
  try {
    res = await fetch(`${BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": geminiKey(), "content-type": "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: `${system}\nRéponds uniquement en français, au format JSON demandé.` }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature, maxOutputTokens: Math.max(4000, maxTokens), responseMimeType: "application/json", responseJsonSchema: schema },
      }),
    });
  } catch (e) {
    throw new EngineError(`Gemini injoignable ou trop lent (${describeNetworkError(e)}).`);
  }
  const text = await res.text();
  if (res.status === 429) {
    const m = /retry in ([\d.]+)s|"retryDelay":\s*"(\d+)s"/i.exec(text);
    const wait = Math.ceil(Number(m?.[1] ?? m?.[2] ?? 60));
    if (/per ?day|PerDay/i.test(text)) throw new GeminiDailyQuotaError(Math.max(wait, 3600), "Quota Gemini du jour atteint.");
    throw new EngineRateLimitError(wait, "Quota Gemini atteint pour la minute en cours.");
  }
  // modèle surchargé : on passe au suivant de la chaîne
  if (res.status === 503 || res.status === 500) throw new EngineRateLimitError(30, "Gemini momentanément surchargé.");
  if (res.status === 401 || res.status === 403) throw new EngineError("Gemini refuse la clé (GEMINI_API_KEY invalide ou révoquée).");
  if (!res.ok) throw new EngineError(`Gemini a répondu HTTP ${res.status} : ${text.slice(0, 200)}`);
  let finish = "";
  try {
    const json = JSON.parse(text) as { candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[] };
    finish = json.candidates?.[0]?.finishReason ?? "";
    const content = (json.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
    return JSON.parse(content);
  } catch {
    throw new EngineParseError(finish === "MAX_TOKENS" ? "réponse coupée (trop longue)" : "JSON invalide");
  }
}
