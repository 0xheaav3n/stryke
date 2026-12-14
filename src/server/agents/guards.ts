/**
 * Garde-fou : un pourcentage cité par un spécialiste qui ne figure pas dans le dossier (à un point près)
 * est marqué « non vérifié » plutôt que présenté comme un fait.
 */
export function flagUnverified(text: string, brief: string) {
  const known = [...brief.matchAll(/([+\-−]?\d+(?:[,.]\d+)?)\s?(?:%|pts)/g)].map((m) => Math.abs(Number(m[1]!.replace("−", "-").replace(",", "."))));
  return text.replace(/(\d+(?:[,.]\d+)?)\s?%/g, (all, n: string) => {
    const v = Number(n.replace(",", "."));
    return known.some((k) => Math.abs(k - v) <= 1) ? all : `${all} (chiffre non vérifié)`;
  });
}


/**
 * Preuve vérifiable : une actualité N# du dossier, ou au moins un nombre (hors 0-2) présent tel quel dans le dossier.
 * Les arguments sans appui factuel restent des avis, ils ne peuvent ni annuler ni réévaluer un pari.
 */
export function grounded(text: string, brief: string, newsRefs: string[]) {
  if (/\bN\d+\b/.test(text) && newsRefs.some((r) => new RegExp(`\\b${r}\\b`).test(text))) return true;
  // citation littérale d'une donnée du dossier (ex. « joueur absent du classement des buteurs de la saison »)
  const t = text.trim().toLowerCase().replace(/[.\s]+$/, "");
  if (t.length >= 15 && brief.toLowerCase().includes(t)) return true;
  // au moins un nombre (> 2) présent dans le dossier, à l'arrondi près (1,9 = 1,90 ; 1,93 ≈ 1,9)
  const val = (n: string) => Number(n.replace(",", "."));
  const nums = (text.match(/\d+(?:[,.]\d+)?/g) ?? []).map(val).filter((n) => n > 2 || !Number.isInteger(n));
  const known = (brief.match(/\d+(?:,\d+)?/g) ?? []).map(val);
  return nums.some((n) => known.some((k) => (Number.isInteger(n) ? k === n : Math.abs(k - n) <= 0.051)));
}
