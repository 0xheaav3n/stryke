/**
 * Catégories d'actualité et classification par règles (déterministe, toujours disponible).
 * Les règles ne déduisent rien : elles reconnaissent des expressions présentes dans le titre et l'extrait.
 */

export const NEWS_CATEGORIES = [
  { id: "INJURY", label: "Blessure", weight: 3 },
  { id: "SUSPENSION", label: "Suspension", weight: 3 },
  { id: "OFFICIAL_LINEUP", label: "Composition officielle", weight: 3 },
  { id: "PROBABLE_LINEUP", label: "Composition probable", weight: 2 },
  { id: "RETURN", label: "Retour d'un joueur", weight: 2 },
  { id: "COACH_CHANGE", label: "Changement d'entraîneur", weight: 3 },
  { id: "FATIGUE", label: "Fatigue et calendrier", weight: 1 },
  { id: "TACTICS", label: "Changement tactique", weight: 1 },
  { id: "STATEMENT", label: "Déclaration", weight: 1 },
  { id: "INTERNAL_TENSION", label: "Tension interne", weight: 1 },
  { id: "INSTITUTIONAL", label: "Contexte institutionnel", weight: 1 },
  { id: "TRANSFER", label: "Mercato", weight: 0 },
  { id: "MOTIVATION", label: "Motivation et dynamique", weight: 1 },
  { id: "EXTERNAL", label: "Conditions extérieures", weight: 1 },
  { id: "REFEREE", label: "Information arbitrale", weight: 1 },
  { id: "GENERAL", label: "Autre actualité", weight: 0 },
] as const;

export type NewsCategoryId = (typeof NEWS_CATEGORIES)[number]["id"];
export const CATEGORY_IDS = NEWS_CATEGORIES.map((c) => c.id) as [NewsCategoryId, ...NewsCategoryId[]];
export const categoryLabel = (id: string | null | undefined) => NEWS_CATEGORIES.find((c) => c.id === id)?.label ?? "Non classé";
export const categoryWeight = (id: string | null | undefined) => NEWS_CATEGORIES.find((c) => c.id === id)?.weight ?? 0;

/** Texte normalisé : minuscules, sans accents, ponctuation réduite à des espaces. */
export function norm(s: string) {
  return ` ${s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’']/g, " ")
    .replace(/[^a-z0-9%+]+/g, " ")
    .trim()} `;
}

/** Expressions par catégorie (français et anglais), comparées au texte normalisé. Ordre = priorité. */
const RULES: { id: NewsCategoryId; terms: string[] }[] = [
  { id: "OFFICIAL_LINEUP", terms: ["compo officielle", "composition officielle", "les compos officielles", "onze de depart officiel", "confirmed line up", "confirmed lineup", "team news confirmed", "starting xi confirmed", "line ups confirmed"] },
  { id: "PROBABLE_LINEUP", terms: ["compo probable", "compos probables", "composition probable", "compositions probables", "onze probable", "predicted line up", "predicted lineup", "possible line up", "probable line up", "expected line up", "team news"] },
  { id: "SUSPENSION", terms: ["suspendu", "suspendus", "suspension", "carton rouge", "expulse", "suspended", "suspension", "red card", "banned for", "ban for", "will miss through suspension"] },
  { id: "INJURY", terms: ["blesse", "blessure", "blessures", "forfait", "indisponible", "incertain", "touche a", "rupture", "entorse", "dechirure", "elongation", "injury", "injured", "injuries", "ruled out", "sidelined", "hamstring", "ankle", "knee", "doubt for", "fitness doubt", "out for"] },
  { id: "RETURN", terms: ["fait son retour", "de retour", "retour de blessure", "reprend l entrainement", "retour dans le groupe", "returns to training", "back in training", "back from injury", "returns from injury", "available again", "fit again", "back in contention"] },
  { id: "COACH_CHANGE", terms: ["limoge", "limogeage", "demis de ses fonctions", "nouvel entraineur", "nouveau coach", "nomme entraineur", "sacked", "dismissed", "new manager", "new head coach", "appointed manager", "appointed head coach", "parts ways with manager", "interim manager"] },
  { id: "REFEREE", terms: ["arbitre", "arbitrage", "var ", "referee", "officiating", "penalty decision"] },
  { id: "TRANSFER", terms: ["mercato", "transfert", "recruter", "recrue", "recrutement", "recrute", "prolongation de contrat", "prolonge", "signe jusqu", "pret", "clause liberatoire", "transfer", "signs", "signing", "loan", "contract extension", "release clause", "bid for", "fee agreed", "here we go"] },
  { id: "FATIGUE", terms: ["calendrier charge", "enchainement", "fatigue", "rotation", "turnover", "fixture congestion", "tired legs", "squad rotation"] },
  { id: "TACTICS", terms: ["tactique", "systeme de jeu", "dispositif", "4 4 2", "4 3 3", "3 5 2", "3 4 3", "4 2 3 1", "tactical", "formation", "back three", "back four", "high press"] },
  { id: "INTERNAL_TENSION", terms: ["tension", "clash", "brouille", "vestiaire", "conflit", "dispute", "rift", "fallout", "row with", "unrest", "dressing room"] },
  { id: "INSTITUTIONAL", terms: ["dncg", "fifa", "uefa", "ligue de football professionnel", "lfp", "federation", "sanction", "commission de discipline", "fair play financier", "rachat", "proprietaire", "takeover", "owner", "points deduction", "premier league charges", "governing body", "investigation", "enquete"] },
  { id: "EXTERNAL", terms: ["meteo", "neige", "pluie", "pelouse", "huis clos", "supporters interdits", "deplacement interdit", "weather", "snow", "pitch", "behind closed doors", "fans banned", "postponed due"] },
  { id: "STATEMENT", terms: ["conference de presse", "declare", "a declare", "selon l entraineur", "interview", "entretien", "press conference", "said", "says", "admits", "insists", "told reporters", "speaking to"] },
  { id: "MOTIVATION", terms: ["serie", "invaincu", "dynamique", "en forme", "crise", "maintien", "titre", "unbeaten", "winning run", "losing streak", "form", "relegation", "title race", "momentum"] },
];

export function classifyByRules(title: string, excerpt: string | null): { category: NewsCategoryId; matched: string | null } {
  const t = norm(`${title} ${excerpt ?? ""}`);
  for (const r of RULES) {
    const hit = r.terms.find((term) => t.includes(` ${norm(term).trim()} `));
    if (hit) return { category: r.id, matched: hit };
  }
  return { category: "GENERAL", matched: null };
}

/** Marqueurs de rumeur ou d'information non confirmée (conditionnel, « selon », « could »…). */
const RUMOUR = [
  "rumeur", "pourrait", "pourraient", "serait", "seraient", "aurait", "auraient", "piste", "selon plusieurs medias", "d apres la presse", "envisage", "dans le viseur", "cible",
  "rumour", "rumor", "could", "would", "set to", "linked with", "eyeing", "considering", "in talks", "reportedly", "according to reports", "monitoring", "keen on", "target",
];

export function rumourMarker(title: string, excerpt: string | null): string | null {
  const t = norm(`${title} ${excerpt ?? ""}`);
  const hit = RUMOUR.find((m) => t.includes(` ${m} `));
  if (hit) return hit;
  return /\?\s*$/.test(title.trim()) ? "titre interrogatif" : null;
}

/** Paires de catégories contradictoires pour un même joueur ou club. */
export const OPPOSED: [NewsCategoryId, NewsCategoryId][] = [
  ["INJURY", "RETURN"],
  ["SUSPENSION", "RETURN"],
];
