import { after } from "next/server";
import { isCronRequest } from "@/server/auth/cron";
import { refreshTick } from "@/server/data-sources/auto-refresh";
import { DAILY_PREP_MIN, parisMinutes } from "@/server/agents/orchestrator";

export const maxDuration = 26;

/**
 * Mise à jour des données sans que personne n'ait l'application ouverte. Appelée par la fonction planifiée
 * Netlify (POST), les tâches planifiées Vercel (GET) ou un service de rappel externe (GET ou POST).
 * À partir de 10 h 30, elle réveille aussi le Lab (/api/cron/lab), qui prépare le billet du jour dans sa propre
 * fonction, avec plus de temps.
 */
export async function GET(req: Request) {
  return POST(req);
}

export async function POST(req: Request) {
  if (!isCronRequest(req)) return Response.json({ error: "interdit" }, { status: 401 });
  if (parisMinutes(new Date()) >= DAILY_PREP_MIN) {
    const auth = req.headers.get("authorization") ?? "";
    const url = new URL("/api/cron/lab", req.url);
    after(() => fetch(url, { method: "POST", headers: { authorization: auth }, signal: AbortSignal.timeout(8_000) }).catch(() => null));
  }
  const r = await refreshTick(18_000);
  return Response.json(r, { headers: { "cache-control": "no-store" } });
}
