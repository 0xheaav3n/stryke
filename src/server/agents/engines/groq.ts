import "server-only";
import type { AgentEngine, EngineStatus } from "../types";
import { EngineError, EngineParseError, EngineQuotaExhaustedError, EngineRateLimitError } from "./errors";
import { describeNetworkError } from "@/server/net/describe-error";
import { GeminiDailyQuotaError, geminiKey, geminiRequest } from "./gemini";

/**
 * Moteur Groq (API compatible OpenAI) : modèles ouverts hébergés, réponse JSON contrainte par un schéma.
 * La clé reste côté serveur (GROQ_API_KEY), jamais envoyée au navigateur.
 * Offre gratuite : quota de requêtes par jour et de tokens par minute ; un dépassement renvoie
 * EngineRateLimitError avec le délai indiqué par Groq.
 */
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
export const GROQ_MODEL =
  process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-120b";
/** Modèle léger, avec son propre quota chez Groq : résumés d'actualité, et relais du Lab quand le quota du jour du modèle principal est épuisé. */
export const GROQ_LIGHT_MODEL =
  process.env.GROQ_LIGHT_MODEL?.trim() || "openai/gpt-oss-20b";
/**
 * Chaîne de modèles : chacun a son propre quota gratuit chez Groq. Quand un modèle atteint sa limite
 * (minute ou jour), la requête passe immédiatement au suivant au lieu d'attendre.
 */
export const GROQ_CHAIN = [
  ...new Set(
    (
      process.env.GROQ_MODELS?.split(",") ?? [
        GROQ_MODEL,
        "qwen/qwen3.8-27b",
        // relais Google Gemini (quota gratuit distinct) si GEMINI_API_KEY est défini : rapide d'abord, puis plus lent
        ...(geminiKey() ? ["gemini/gemini-3.1-flash-lite"] : []),
        GROQ_LIGHT_MODEL,
        ...(geminiKey() ? ["gemini/gemini-flash-latest"] : []),
      ]
    )
      .map((m) => m.trim())
      .filter(Boolean),
  ),
];
const GEMINI_TIMEOUT_MS = Number(process.env.GEMINI_TIMEOUT_SECONDS || 18) * 1000;
const TIMEOUT_MS = Number(process.env.GROQ_TIMEOUT_SECONDS || 25) * 1000;

const key = () => process.env.GROQ_API_KEY?.trim() || "";

/** Délai Groq : en-tête retry-after (secondes) ou « try again in 12.3s » dans le message. */
function waitFrom(res: Response, body: string) {
  const header = Number(res.headers.get("retry-after"));
  if (Number.isFinite(header) && header > 0) return Math.ceil(header);
  const m = /try again in (?:(\d+)m)?([\d.]+)s/i.exec(body);
  if (m) return Math.ceil(Number(m[1] ?? 0) * 60 + Number(m[2]));
  return 20;
}

/**
 * Mode strict de Groq : tous les champs requis et aucune propriété supplémentaire. Les bornes
 * (longueur, minimum…) restent contrôlées ensuite par Zod côté application.
 */
export function strictSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(strictSchema);
  if (!schema || typeof schema !== "object") return schema;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema as Record<string, unknown>)) {
    if (
      [
        "maxLength",
        "minLength",
        "minimum",
        "maximum",
        "maxItems",
        "minItems",
        "description",
      ].includes(k)
    )
      continue;
    out[k] = strictSchema(v);
  }
  if (
    out.type === "object" &&
    out.properties &&
    typeof out.properties === "object"
  ) {
    out.required = Object.keys(out.properties as object);
    out.additionalProperties = false;
  }
  return out;
}

export async function groqStatus(): Promise<EngineStatus> {
  const ready = key().length > 0;
  return {
    mode: "GROQ",
    connected: ready,
    ready,
    model: GROQ_MODEL,
    models: GROQ_CHAIN,
    detail: ready
      ? `IA connectée · modèles ${GROQ_CHAIN.join(", ")} (hébergés, quotas séparés : relais automatique quand l'un est épuisé).`
      : "Clé Groq absente : ajoutez GROQ_API_KEY dans les variables d'environnement.",
  };
}

export const groqEngine: AgentEngine = {
  status: groqStatus,
  async completeJson({ system, prompt, schema, temperature = 0.4, light, maxTokens, timeoutMs }) {
    if (!key()) throw new EngineError("Clé Groq absente (GROQ_API_KEY).");
    const order = light ? [GROQ_LIGHT_MODEL, ...GROQ_CHAIN.filter((m) => m !== GROQ_LIGHT_MODEL)] : GROQ_CHAIN;
    let wait = Infinity;
    let allDaily = true;
    let lastError: EngineError | null = null;
    for (const model of order) {
      const until = blocked.get(model);
      if (until && until.at > Date.now()) {
        wait = Math.min(wait, (until.at - Date.now()) / 1000);
        if (!until.daily) allDaily = false;
        continue;
      }
      try {
        const out = model.startsWith("gemini/")
          ? await geminiRequest(model.slice(7), { system, prompt, schema: strictSchema(schema), temperature, timeoutMs: timeoutMs ?? GEMINI_TIMEOUT_MS, maxTokens })
          : await request(model, { system, prompt, schema, temperature, maxTokens, timeoutMs });
        served = model;
        return out;
      } catch (e) {
        // modèle injoignable, trop lent ou en erreur : on passe au suivant (une réponse mal formée, elle, est redemandée)
        if (!(e instanceof EngineRateLimitError)) {
          if (e instanceof EngineParseError || !(e instanceof EngineError)) throw e;
          blocked.set(model, { at: Date.now() + 5 * 60_000, daily: false });
          lastError = e;
          allDaily = false;
          continue;
        }
        const daily = e instanceof DailyQuotaError || e instanceof GeminiDailyQuotaError;
        blocked.set(model, { at: Date.now() + e.waitSeconds * 1000, daily });
        wait = Math.min(wait, e.waitSeconds);
        if (!daily) allDaily = false;
      }
    }
    if (lastError && !Number.isFinite(wait)) throw lastError;
    const secs = Math.max(1, Math.ceil(Number.isFinite(wait) ? wait : 60));
    if (allDaily) throw new EngineQuotaExhaustedError(secs, `Quota du jour de l'IA gratuite atteint sur tous les modèles (${order.length}).`);
    throw new EngineRateLimitError(secs, "Quota de l'IA gratuite atteint pour la minute sur tous les modèles.");
  },
};

let served: string | null = null;
/** Modèle qui a produit la dernière réponse (diagnostic). */
export const lastServedModel = () => served;

/** Modèles momentanément indisponibles (quota), mémorisés par instance pour ne pas les solliciter en vain. */
const blocked = new Map<string, { at: number; daily: boolean }>();
class DailyQuotaError extends EngineRateLimitError {}

async function request(
  model: string,
  {
    system,
    prompt,
    schema,
    temperature,
    maxTokens = 2000,
    timeoutMs = TIMEOUT_MS,
  }: { system: string; prompt: string; schema: object; temperature: number; maxTokens?: number; timeoutMs?: number },
) {
  let res: Response;
  try {
    res = await fetch(GROQ_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key()}`,
        "content-type": "application/json",
      },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model,
        temperature,
        max_completion_tokens: maxTokens,
        ...(model.startsWith("openai/gpt-oss")
          ? { reasoning_effort: "low" }
          : {}),
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "reponse",
            strict: true,
            schema: strictSchema(schema),
          },
        },
        messages: [
          {
            role: "system",
            content: `${system}\nRéponds uniquement en français, au format JSON demandé.`,
          },
          { role: "user", content: prompt },
        ],
      }),
    });
  } catch (e) {
    throw new EngineError(
      `Groq injoignable ou trop lent (${describeNetworkError(e)}).`,
    );
  }
  const text = await res.text();
  if (res.status === 429 && /per day|TPD|RPD/i.test(text))
    throw new DailyQuotaError(
      waitFrom(res, text),
      "Quota Groq du jour atteint.",
    );
  if (res.status === 429)
    throw new EngineRateLimitError(
      waitFrom(res, text),
      "Quota Groq atteint pour la minute en cours.",
    );
  if (res.status === 401 || res.status === 403)
    throw new EngineError(
      "Groq refuse la clé (GROQ_API_KEY invalide ou révoquée).",
    );
  if (
    res.status === 400 &&
    /json|schema|validate|failed_generation/i.test(text)
  )
    throw new EngineParseError("réponse non conforme au format demandé");
  if (!res.ok)
    throw new EngineError(
      `Groq a répondu HTTP ${res.status} : ${text.slice(0, 200)}`,
    );
  let content = "";
  let finish = "";
  try {
    const json = JSON.parse(text) as {
      choices?: { message?: { content?: string }; finish_reason?: string }[];
    };
    content = json.choices?.[0]?.message?.content ?? "";
    finish = json.choices?.[0]?.finish_reason ?? "";
    return JSON.parse(content);
  } catch {
    throw new EngineParseError(
      finish === "length" ? "réponse coupée (trop longue)" : "JSON invalide",
    );
  }
}
