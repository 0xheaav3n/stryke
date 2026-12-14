import { legPick } from "@/features/bankroll/combo";

/**
 * Traduction en langage courant de ce qui s'affiche dans la discussion du Lab.
 * Les spécialistes raisonnent sur des références (C3, M1, N2) et des sigles (EV, p_modèle) ;
 * l'utilisateur, lui, lit « Victoire de Lyon », « Lyon – Nice », « L'Équipe », « rentabilité ».
 * Rien n'est inventé : chaque référence est remplacée par ce qu'elle désigne dans le dossier.
 */

export interface PlainCandidate {
  ref: string;
  matchRef: string;
  matchLabel: string;
  market: string;
  selection: string;
}
export interface PlainNews {
  ref: string;
  source: string;
}

/** « Victoire de Lyon », « Match nul », « Plus de 2,5 buts ». */
export function plainPick(c: { matchLabel: string; market: string; selection: string }) {
  const p = legPick(c.matchLabel, c.market, c.selection);
  if (c.market === "1X2" && c.selection !== "X") return /^[aeiouyéèêh]/i.test(p) ? `Victoire d'${p}` : `Victoire de ${p}`;
  return p;
}

/** « 62 % de chances » : une probabilité dite simplement. */
export function plainChance(p: number) {
  const n = Math.round(p * 100);
  if (n >= 95) return "quasi certain";
  if (n < 5) return "moins de 5 % de chances";
  return `${n} % de chances`;
}

/** Ce que l'espérance veut dire pour le parieur, sans le mot « espérance ». */
export function plainValue(ev: number) {
  if (ev > 0.03) return "la cote paie plus que le risque réel : pari rentable à long terme";
  if (ev >= -0.03) return "cote à peu près juste : ni bonne ni mauvaise affaire";
  return "cote un peu trop basse pour être rentable à long terme";
}

const SOURCE_SHORT = (s: string) => s.split(" · ")[0]!.trim();

/** Remplace références et sigles par du texte lisible. */
export function plainText(text: string, cands: PlainCandidate[], news: PlainNews[]) {
  const cand = new Map(cands.map((c) => [c.ref.toUpperCase(), c]));
  const match = new Map(cands.map((c) => [c.matchRef.toUpperCase(), c.matchLabel]));
  const src = new Map(news.map((n) => [n.ref.toUpperCase(), SOURCE_SHORT(n.source)]));
  let t = text;
  // « (M3) », « (N3, L'Équipe) », « (C9) » : parenthèses de référence
  t = t.replace(/\s*\((M\d+)\)/gi, "");
  t = t.replace(/\s*\((C\d+)\)/gi, "");
  t = t.replace(/\((N\d+)(?:[,;][^)]*)?\)/gi, (_, r: string) => (src.has(r.toUpperCase()) ? `(${src.get(r.toUpperCase())})` : ""));
  // « C9 Swansea » : la référence précède déjà le nom → on retire la référence
  t = t.replace(/\b(C\d+)\b(\s+)(\S+)/gi, (all, r: string, sp: string, next: string) => {
    const c = cand.get(r.toUpperCase());
    if (!c) return all;
    const label = plainPick(c);
    const first = next.replace(/[^\p{L}\d]/gu, "").toLowerCase();
    return first && label.toLowerCase().includes(first) ? next : `${label}${sp}${next}`;
  });
  t = t.replace(/\b(C\d+)\b/gi, (all, r: string) => (cand.get(r.toUpperCase()) ? plainPick(cand.get(r.toUpperCase())!) : all));
  t = t.replace(/\b(M\d+)\b/gi, (all, r: string) => match.get(r.toUpperCase()) ?? all);
  // N# seul : « selon N3 » → « selon L'Équipe » ; ailleurs la source va entre parenthèses
  t = t.replace(/(selon |par |d'après )?\b(N\d+)\b/gi, (_all, intro: string | undefined, r: string) => {
    const name = src.get(r.toUpperCase());
    if (!name) return intro ? `${intro}une actualité` : "";
    return intro ? `${intro}${name}` : `(${name})`;
  });
  // source répétée (« L'Équipe L'Équipe », « L'Équipe (L'Équipe) ») : une seule fois
  for (const name of new Set(src.values())) {
    const e = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    t = t.replace(new RegExp(`${e}\\s*\\(?${e}\\)?`, "g"), name).replace(new RegExp(`\\(${e}\\)\\s*\\(${e}\\)`, "g"), `(${name})`);
  }
  // libellé de pari répété (« Lazio ou nul en Lazio ou nul ») : une seule fois
  for (const label of new Set(cands.map(plainPick))) {
    const e = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    t = t.replace(new RegExp(`${e}(?:\\s+(?:en|sur|:|,|—|-))?\\s+${e}`, "gi"), label);
  }
  // sigles et notations
  t = t
    .replace(/p_march[ée]/gi, "le marché")
    .replace(/p_mod[èe]le/gi, "le modèle")
    .replace(/p_retenue/gi, "notre estimation")
    .replace(/\bEV\b/g, "rentabilité")
    .replace(/(\d)\s?pts\b/g, "$1 points")
    .replace(/@\s?(\d+[,.]\d+)/g, "à $1")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    .trim();
  return t;
}
