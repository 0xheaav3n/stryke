import { isAuthenticated } from "@/server/auth/guard";
import { after, connection } from "next/server";
import { getLiveBoard, refreshLive } from "@/server/services/live";

export const maxDuration = 30;

/**
 * Tableau du direct : lu en base sans cache. Si les scores datent de plus de 30 s, une mise à jour
 * (ESPN puis football-data.org) est lancée après la réponse : le tour suivant du navigateur la reçoit.
 */
export async function GET() {
  if (!(await isAuthenticated())) return Response.json({ error: "non_authentifie" }, { status: 401 });
  await connection();
  const board = await getLiveBoard();
  const age = board.refreshedAt ? Date.now() - new Date(board.refreshedAt).getTime() : Infinity;
  if (age > 30_000) after(() => refreshLive());
  return Response.json(board, { headers: { "cache-control": "no-store, max-age=0" } });
}
