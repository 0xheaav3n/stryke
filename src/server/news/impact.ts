import "server-only";
import { db } from "@/server/db";
import { startDebate } from "@/server/agents/orchestrator";
import { categoryLabel } from "./categories";

/**
 * Relance d'une analyse après une information importante : une NOUVELLE version est créée (parentDebateId),
 * l'ancienne reste intacte. La note de changement est rédigée par l'application à partir des faits enregistrés.
 */
export async function relaunchAnalysis(previousDebateId: string) {
  const prev = await db.debate.findUnique({
    where: { id: previousDebateId },
    include: { matchLinks: { orderBy: { ref: "asc" } }, impactsFrom: { where: { status: "PENDING" }, include: { article: { include: { source: true } } } } },
  });
  if (!prev) return { ok: false as const, error: "Analyse introuvable." };
  if (prev.status !== "CLOSED") return { ok: false as const, error: "Seule une analyse terminée peut être relancée." };
  const matchIds = prev.matchLinks.length ? prev.matchLinks.map((l) => l.matchId) : prev.matchId ? [prev.matchId] : [];
  const fmt = (d: Date | null) => (d ? d.toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "non daté");
  const changeNote = prev.impactsFrom.length
    ? prev.impactsFrom.map((i) => `${categoryLabel(i.article.categoryId)} — « ${i.article.title} » (${i.article.source.name}, ${fmt(i.article.publishedAt)}, niveau ${i.article.confirmation})`).join(" ; ")
    : "Relance manuelle sans nouvelle information enregistrée (mise à jour des données du dossier).";
  const res = await startDebate(matchIds, { parentDebateId: prev.id, changeNote });
  if (!res.ok) return res;
  if (prev.impactsFrom.length) {
    await db.newsDecisionImpact.updateMany({ where: { id: { in: prev.impactsFrom.map((i) => i.id) } }, data: { status: "RERUN", newDebateId: res.id } });
  }
  return res;
}

export async function dismissImpact(id: number) {
  await db.newsDecisionImpact.update({ where: { id }, data: { status: "DISMISSED" } });
}
