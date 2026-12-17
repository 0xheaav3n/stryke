import { after } from "next/server";
import { isCronRequest } from "@/server/auth/cron";
import { labTick } from "@/server/agents/lab-tick";

export const maxDuration = 120;

/**
 * Prépare le billet du jour sans que personne n'ait l'application ouverte (disponible à midi). Appelée par la
 * mise à jour planifiée (/api/cron/refresh) ou directement par une tâche planifiée. Répond tout de suite et
 * travaille ensuite, dans la limite de durée de la fonction.
 */
export async function GET(req: Request) {
  return POST(req);
}

export async function POST(req: Request) {
  if (!isCronRequest(req)) return Response.json({ error: "interdit" }, { status: 401 });
  after(() => labTick(100_000).then((r) => console.log("lab-tick", JSON.stringify(r))).catch((e) => console.error("lab-tick", e)));
  return Response.json({ ok: true }, { status: 202, headers: { "cache-control": "no-store" } });
}
