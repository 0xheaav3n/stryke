import { isCronRequest } from "@/server/auth/cron";
import { refreshTick } from "@/server/data-sources/auto-refresh";

export const maxDuration = 26;

/**
 * Mise à jour des données sans que personne n'ait l'application ouverte. Appelée par la fonction planifiée
 * Netlify (POST), les tâches planifiées Vercel (GET) ou un service de rappel externe (GET ou POST).
 */
export async function GET(req: Request) {
  return POST(req);
}

export async function POST(req: Request) {
  if (!isCronRequest(req)) return Response.json({ error: "interdit" }, { status: 401 });
  const r = await refreshTick(18_000);
  return Response.json(r, { headers: { "cache-control": "no-store" } });
}
