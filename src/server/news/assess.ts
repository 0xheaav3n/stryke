/**
 * Règles pures de vérification (sans base de données, testables).
 * La réputation d'un média n'est jamais une confirmation : seuls comptent le caractère officiel de la source,
 * le nombre d'éditeurs indépendants, les marqueurs de rumeur, les contradictions et l'ancienneté.
 */
import { norm, OPPOSED, type NewsCategoryId } from "./categories";

export type ConfirmationLevel = "A" | "B" | "C" | "D" | "E";

export const CONFIRMATION_LABELS: Record<ConfirmationLevel, { short: string; long: string }> = {
  A: { short: "Officiel", long: "Source officielle (club, compétition, joueur)" },
  B: { short: "Recoupé", long: "Plusieurs sources indépendantes" },
  C: { short: "Source unique", long: "Une seule source journalistique" },
  D: { short: "Rumeur", long: "Rumeur ou information au conditionnel" },
  E: { short: "Contestée ou ancienne", long: "Contredite par une autre source, ou ancienne" },
};

export const STALE_DAYS = 7;
export const CORROBORATION_HOURS = 48;
export const CONFLICT_HOURS = 72;

const STOPWORDS = new Set(
  "avec dans pour mais plus sans sous cette apres avant contre selon entre leur leurs depuis encore toujours alors their there with from after before about against would could should which while where what when will have been into over under than then this that these those match club team coach player says said joueur equipe entraineur football ligue league premier serie liga bundesliga champions".split(" "),
);

/** Mots significatifs d'un titre (noms propres, termes rares), hors noms d'équipes déjà rattachées. */
export function significantTokens(text: string, exclude: string[] = []): Set<string> {
  const ex = new Set(exclude.flatMap((e) => norm(e).trim().split(" ")));
  return new Set(norm(text).trim().split(" ").filter((w) => w.length >= 5 && !STOPWORDS.has(w) && !ex.has(w) && !/^\d+$/.test(w)));
}

export interface AssessInput {
  id: string;
  publisher: string;
  tier: string;
  category: string | null;
  teamIds: string[];
  tokens: Set<string>;
  at: Date; // publication, à défaut date de collecte
  rumour: boolean;
}

const hours = (a: Date, b: Date) => Math.abs(a.getTime() - b.getTime()) / 3_600_000;
const shareTeam = (a: AssessInput, b: AssessInput) => a.teamIds.some((t) => b.teamIds.includes(t));
const shareSubject = (a: AssessInput, b: AssessInput) => [...a.tokens].some((t) => b.tokens.has(t));

/** Deux éléments parlent du même fait : même club, même catégorie sportive, un mot significatif commun, éditeurs différents. */
export function corroborates(a: AssessInput, b: AssessInput) {
  return a.id !== b.id && a.publisher !== b.publisher && !b.rumour && a.category !== null && a.category !== "GENERAL" && a.category === b.category &&
    shareTeam(a, b) && shareSubject(a, b) && hours(a.at, b.at) <= CORROBORATION_HOURS;
}

/** Deux éléments se contredisent : catégories opposées (blessé / de retour), même club, même sujet, éditeurs différents. */
export function contradicts(a: AssessInput, b: AssessInput) {
  if (a.id === b.id || a.publisher === b.publisher || !a.category || !b.category) return false;
  const opposed = OPPOSED.some(([x, y]) => (a.category === x && b.category === y) || (a.category === y && b.category === x));
  return opposed && shareTeam(a, b) && shareSubject(a, b) && hours(a.at, b.at) <= CONFLICT_HOURS;
}

export function confirmationLevel(a: AssessInput, others: AssessInput[], hasConflict: boolean, now = new Date()): { level: ConfirmationLevel; reason: string } {
  if (hasConflict) return { level: "E", reason: "Contredite par une autre source sur le même sujet" };
  if ((now.getTime() - a.at.getTime()) / 86_400_000 > STALE_DAYS) return { level: "E", reason: `Publiée il y a plus de ${STALE_DAYS} jours` };
  if (a.rumour) return { level: "D", reason: "Formulée comme une rumeur ou au conditionnel" };
  if (a.tier === "OFFICIAL") return { level: "A", reason: "Publiée par une source officielle" };
  const backers = new Set(others.filter((o) => corroborates(a, o)).map((o) => o.publisher));
  if (backers.size >= 1) return { level: "B", reason: `Recoupée par ${[...backers].join(", ")}` };
  return { level: "C", reason: "Source journalistique unique à ce stade" };
}

export type { NewsCategoryId };
