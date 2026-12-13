import { isCronRequest } from "@/server/auth/cron";
import { refreshTick } from "@/server/data-sources/auto-refresh";

export const maxDuration = 26;

/** Appelée par la fonction planifiée Netlify : met à jour les données sans que personne n'ait l'application ouverte. */
export async function POST(req: Request) {
  if (!isCronRequest(req)) return Response.json({ error: "interdit" }, { status: 401 });
  const r = await refreshTick(18_000);
  return Response.json(r, { headers: { "cache-control": "no-store" } });
}
