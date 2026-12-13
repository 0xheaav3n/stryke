import { isAuthenticated } from "@/server/auth/guard";
import { getDebateLive } from "@/server/services/ai-room";

/** État d'un débat (pour le suivi en direct). Lecture seule, aucune donnée sensible. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAuthenticated())) return Response.json({ error: "non_authentifie" }, { status: 401 });
  const { id } = await params;
  const d = await getDebateLive(id);
  if (!d) return Response.json({ error: "not_found" }, { status: 404 });
  return Response.json(
    {
      status: d.status,
      verdict: d.verdict,
      summary: d.summary,
      error: d.error,
      thinkingAgentId: d.thinkingAgentId,
      messages: d.messages.map((m) => ({ id: m.id, agentId: m.agentId, round: m.round, stance: m.stance, content: m.content, replyToAgentId: m.replyTo?.agentId ?? null, suggestionId: m.suggestionId })),
      proposals: d.suggestions.map((s) => ({ id: s.id, kind: s.kind, status: s.status, odds: s.odds, legs: s.legs.map((l) => ({ matchLabel: l.matchLabel, market: l.market, selection: l.selection, odds: l.odds })) })),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
