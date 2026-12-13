import { isAuthenticated } from "@/server/auth/guard";
import { advanceDebate } from "@/server/agents/orchestrator";

export const maxDuration = 26;

/**
 * Fait avancer un débat d'une étape (une intervention d'agent). Utilisé en ligne (serverless), où aucune tâche
 * de fond ne survit à une requête : la page du débat appelle cette route en boucle tant que le débat tourne.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAuthenticated())) return Response.json({ error: "non_authentifie" }, { status: 401 });
  const { id } = await params;
  const r = await advanceDebate(id);
  return Response.json(r, { headers: { "cache-control": "no-store" } });
}
