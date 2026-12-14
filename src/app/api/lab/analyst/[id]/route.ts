import { isAuthenticated } from "@/server/auth/guard";
import { runAnalyst } from "@/server/agents/analyst";

/** Une analyse de journée : cotes, dossier, un appel à l'IA, contrôle du billet (quelques dizaines de secondes). */
export const maxDuration = 120;

/** Réalise l'analyse en attente (appelée par la page du Lab) ; « busy » si une autre requête s'en occupe déjà. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAuthenticated())) return Response.json({ error: "non_authentifie" }, { status: 401 });
  const { id } = await params;
  const r = await runAnalyst(id);
  return Response.json(r, { headers: { "cache-control": "no-store" } });
}
