import { isAuthenticated } from "@/server/auth/guard";
import { refreshTick } from "@/server/data-sources/auto-refresh";

export const maxDuration = 26;

/**
 * Mise à jour en arrière-plan déclenchée par l'application ouverte (en plus de la tâche planifiée).
 * Une seule étape courte par appel, pour ne jamais ralentir la navigation.
 */
export async function POST() {
  if (!(await isAuthenticated())) return Response.json({ error: "non_authentifie" }, { status: 401 });
  const r = await refreshTick(10_000);
  return Response.json({ changed: r.changed, busy: r.busy ?? false, ran: r.ran, error: r.error ?? null }, { headers: { "cache-control": "no-store" } });
}
