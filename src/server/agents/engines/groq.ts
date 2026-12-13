import "server-only";
import type { AgentEngine, EngineStatus } from "../types";
import { EngineError, EngineParseError, EngineRateLimitError } from "./errors";
import { describeNetworkError } from "@/server/net/describe-error";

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
function strictSchema(schema: unknown): unknown {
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
    models: [GROQ_MODEL],
    detail: ready
      ? `Groq connecté · modèle ${GROQ_MODEL} (hébergé). Offre gratuite : un débat prend quelques minutes à cause du quota par minute.`
      : "Clé Groq absente : ajoutez GROQ_API_KEY dans les variables d'environnement.",
  };
}

export const groqEngine: AgentEngine = {
  status: groqStatus,
  async completeJson({ system, prompt, schema, temperature = 0.4, light }) {
    if (!key()) throw new EngineError("Clé Groq absente (GROQ_API_KEY).");
    const primaryOut = primaryDailyExhaustedUntil > Date.now();
    const model = light || primaryOut ? GROQ_LIGHT_MODEL : GROQ_MODEL;
    try {
      return await request(model, { system, prompt, schema, temperature });
    } catch (e) {
      // quota du JOUR du modèle principal épuisé : on passe sur le modèle léger jusqu'à sa remise à zéro
      if (
        e instanceof DailyQuotaError &&
        model === GROQ_MODEL &&
        GROQ_LIGHT_MODEL !== GROQ_MODEL
      ) {
        primaryDailyExhaustedUntil = Date.now() + e.waitSeconds * 1000;
        return request(GROQ_LIGHT_MODEL, {
          system,
          prompt,
          schema,
          temperature,
        });
      }
      throw e;
    }
  },
};

let primaryDailyExhaustedUntil = 0;
class DailyQuotaError extends EngineRateLimitError {}

async function request(
  model: string,
  {
    system,
    prompt,
    schema,
    temperature,
  }: { system: string; prompt: string; schema: object; temperature: number },
) {
  let res: Response;
  try {
    res = await fetch(GROQ_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key()}`,
        "content-type": "application/json",
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      body: JSON.stringify({
        model,
        temperature,
        max_completion_tokens: 2000,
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
