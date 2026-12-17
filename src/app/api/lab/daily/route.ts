import { connection } from "next/server";
import { isAuthenticated } from "@/server/auth/guard";
import { db } from "@/server/db";
import { dailyInfo } from "@/server/agents/orchestrator";
import { ANALYST_PREFIX, readReport } from "@/server/agents/analyst-report";

/** État du billet du jour, pour la notification à l'arrivée dans l'application. */
export async function GET() {
  await connection();
  if (!(await isAuthenticated())) return Response.json({ error: "non_authentifie" }, { status: 401 });
  const { debateId, held } = await dailyInfo();
  const none = Response.json({ ready: false }, { headers: { "cache-control": "no-store" } });
  if (!debateId || held) return none;
  const d = await db.debate.findUnique({
    where: { id: debateId },
    select: { status: true, messages: { where: { content: { startsWith: ANALYST_PREFIX } }, select: { content: true }, take: 1 } },
  });
  const report = d?.status === "CLOSED" && d.messages[0] ? readReport(d.messages[0].content) : null;
  if (report?.v !== 3) return none;
  const picks = report.matches.filter((m) => m.pick);
  return Response.json(
    { ready: true, debateId, matches: report.matches.length, picks: picks.length, strong: picks.filter((m) => m.confiance === "forte").length },
    { headers: { "cache-control": "no-store" } },
  );
}
