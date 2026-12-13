/**
 * États dérivés, purs et testables : fraîcheur d'une source (LIVE uniquement si la collecte est à l'heure)
 * et indicateur d'impact contextuel d'un match.
 */
import { categoryLabel, categoryWeight } from "./categories";

export type Freshness = "LIVE" | "LATE" | "ERROR" | "DISABLED" | "NEVER";

export function sourceFreshness(s: { status: string; enabled: boolean; intervalMinutes: number; lastSuccessAt: Date | null }, now = new Date()): Freshness {
  if (!s.enabled || s.status === "DISABLED") return "DISABLED";
  if (!s.lastSuccessAt) return s.status === "ERROR" ? "ERROR" : "NEVER";
  if (s.status === "ERROR") return "ERROR";
  // Tolérance : deux intervalles + 2 minutes (le tick de l'ordonnanceur est d'une minute).
  const maxAge = (s.intervalMinutes * 2 + 2) * 60_000;
  return now.getTime() - s.lastSuccessAt.getTime() <= maxAge ? "LIVE" : "LATE";
}

export const FRESHNESS_LABEL: Record<Freshness, string> = {
  LIVE: "En direct",
  LATE: "En retard",
  ERROR: "Indisponible",
  DISABLED: "Désactivée",
  NEVER: "Jamais collectée",
};

export type ImpactLevel = "NONE" | "LOW" | "MODERATE" | "HIGH" | "CRITICAL" | "UNKNOWN";
export const IMPACT_LABEL: Record<ImpactLevel, string> = {
  UNKNOWN: "Non évaluable",
  NONE: "Aucun signal",
  LOW: "Faible",
  MODERATE: "Modéré",
  HIGH: "Important",
  CRITICAL: "Critique",
};

const LEVEL_FACTOR: Record<string, number> = { A: 1, B: 1, C: 0.7, D: 0.25, E: 0.15 };

export interface ImpactArticle {
  id: string;
  title: string;
  source: string;
  publishedAt: Date | null;
  category: string | null;
  level: string;
}

/**
 * Indicateur contextuel (pas une probabilité) : somme pondérée catégorie × niveau de confirmation.
 * Une rumeur pèse peu ; sans collecte réussie, l'indicateur est « non évaluable » plutôt que « faible ».
 */
export function contextImpact(articles: ImpactArticle[], collectionWorks: boolean): { level: ImpactLevel; score: number; reasons: { article: ImpactArticle; points: number; why: string }[] } {
  if (!collectionWorks) return { level: "UNKNOWN", score: 0, reasons: [] };
  const reasons = articles
    .map((a) => ({ article: a, points: categoryWeight(a.category) * (LEVEL_FACTOR[a.level] ?? 0.5), why: `${categoryLabel(a.category)} · niveau ${a.level}` }))
    .filter((r) => r.points > 0)
    .sort((x, y) => y.points - x.points);
  const score = Math.round(reasons.reduce((s, r) => s + r.points, 0) * 10) / 10;
  const level: ImpactLevel = score === 0 ? "NONE" : score < 2 ? "LOW" : score < 4 ? "MODERATE" : score < 7 ? "HIGH" : "CRITICAL";
  return { level, score, reasons: reasons.slice(0, 5) };
}
