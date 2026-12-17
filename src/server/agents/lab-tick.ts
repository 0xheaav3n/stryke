import "server-only";
import { db } from "@/server/db";
import { ANALYST_MODE, runAnalyst } from "./analyst";
import { DAILY_PREP_MIN, ensureDailyAnalysis, parisMinutes } from "./orchestrator";

/**
 * Le Lab travaille sans personne devant l'écran : à partir de 10 h 30 (heure de Paris), lance le billet du jour
 * s'il manque, puis fait avancer l'analyse en cours (billet du jour, ou analyse d'un match laissée en route)
 * étape par étape, dans le temps donné. Une page ouverte sur le Lab peut avancer en même temps : chaque étape est
 * réservée par une seule requête à la fois.
 */
export async function labTick(budgetMs: number, now = new Date()) {
  const started = Date.now();
  const due = parisMinutes(now) >= DAILY_PREP_MIN;
  const launched = due ? await ensureDailyAnalysis().catch(() => null) : null;
  const running = await db.debate.findFirst({ where: { status: "RUNNING", mode: ANALYST_MODE }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!running) return { launched: launched?.started ?? null, steps: 0, status: "idle" as const };
  let steps = 0;
  let status: "busy" | "done" | "error" = "busy";
  // une étape dure de quelques secondes à une minute (appel à l'IA) : on n'en commence pas une sans marge
  while (Date.now() - started < budgetMs * 0.55) {
    const r = await runAnalyst(running.id);
    status = r.status;
    if (r.status !== "busy") break;
    steps++;
    // étape réservée par une autre requête : inutile d'insister
    if (!r.partial && !r.progress) break;
  }
  return { launched: launched?.started ?? null, steps, status };
}
