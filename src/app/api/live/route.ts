import { isAuthenticated } from "@/server/auth/guard";
import { connection } from "next/server";
import { getLiveBoard } from "@/server/services/live";

/** Tableau du direct (lecture en cache ; la mise à jour automatique rafraîchit la source en arrière-plan). */
export async function GET() {
  if (!(await isAuthenticated())) return Response.json({ error: "non_authentifie" }, { status: 401 });
  await connection();
  return Response.json(await getLiveBoard(), { headers: { "cache-control": "no-store" } });
}
