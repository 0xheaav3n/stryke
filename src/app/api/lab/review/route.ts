import { connection } from "next/server";
import { isAuthenticated } from "@/server/auth/guard";
import { getDayReview } from "@/server/services/day-review";

/** État du bilan du jour, pour la notification quand le dernier match du jour est terminé. */
export async function GET() {
  await connection();
  if (!(await isAuthenticated())) return Response.json({ error: "non_authentifie" }, { status: 401 });
  const r = await getDayReview().catch(() => null);
  const headers = { "cache-control": "no-store" };
  if (!r?.complete) return Response.json({ ready: false }, { headers });
  return Response.json({ ready: true, day: r.day, won: r.lab.won, settled: r.lab.settled, played: r.played.total, missed: r.missed.length }, { headers });
}
