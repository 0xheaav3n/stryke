import { connection } from "next/server";
import { isAuthenticated } from "@/server/auth/guard";
import { db } from "@/server/db";
import { parisDayBounds } from "@/server/agents/orchestrator";
import { followedMatchWhere } from "@/server/services/scope";
import { ACTIVE_PROVIDER_ID } from "@/server/data-sources/registry";

/** Phrase du jour de la cinématique d'ouverture : pronos du Lab validés la veille et matchs du jour. */
export async function GET() {
  if (!(await isAuthenticated())) return Response.json({ line: null }, { status: 401 });
  await connection();
  const now = new Date();
  const today = parisDayBounds(now, 0);
  const yesterday = parisDayBounds(now, -1);
  const [matches, past] = await Promise.all([
    db.match.count({ where: { source: ACTIVE_PROVIDER_ID, ...followedMatchWhere(), kickoff: { gte: today.start, lt: today.end }, status: { notIn: ["CANCELLED", "POSTPONED"] } } }),
    db.match.findMany({ where: { source: ACTIVE_PROVIDER_ID, kickoff: { gte: yesterday.start, lt: yesterday.end } }, select: { id: true } }),
  ]);
  const legs = past.length
    ? await db.suggestionLeg.findMany({ where: { matchId: { in: past.map((m) => m.id) }, suggestion: { risk: { startsWith: "LAB_" } } }, select: { result: true } })
    : [];
  const won = legs.filter((l) => l.result === "WON").length;
  const parts = [
    won ? `${won} prono${won > 1 ? "s" : ""} du Lab validé${won > 1 ? "s" : ""} hier` : null,
    matches ? `${matches} match${matches > 1 ? "s" : ""} aujourd'hui` : null,
  ].filter(Boolean);
  return Response.json({ line: parts.length ? parts.join(" · ") : null }, { headers: { "Cache-Control": "private, max-age=300" } });
}
