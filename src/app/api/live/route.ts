import { isAuthenticated } from "@/server/auth/guard";
import { connection } from "next/server";
import { getLiveBoard, refreshLive } from "@/server/services/live";

/** Tableau du direct : rafraîchit la source (au plus toutes les 30 s) puis renvoie les matchs du jour. */
export async function GET() {
  if (!(await isAuthenticated())) return Response.json({ error: "non_authentifie" }, { status: 401 });
  await connection();
  await refreshLive();
  return Response.json(await getLiveBoard(), { headers: { "cache-control": "no-store" } });
}
