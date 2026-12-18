/**
 * Justesse et preuve du Lab : juger les pronos sur leurs probabilités, pas sur le taux de réussite.
 *
 *  - Score de Brier : moyenne de (probabilité annoncée − résultat)², 0 = parfait, 0,25 = pile ou face à 50 %.
 *    Calculé pour la probabilité du Lab, celle du marché (marge retirée) et celle du modèle de buts.
 *  - Score de compétence du modèle face au marché : 1 − Brier(modèle) / Brier(marché). Positif seulement si le modèle
 *    prévoit mieux que les cotes, sur les mêmes pronos.
 *  - Calibration : par tranche de probabilité annoncée, la part de pronos réellement passés.
 *  - Preuve : avance moyenne = résultat (1 ou 0) − probabilité payée par la cote (1 / cote, marge comprise).
 *    Un favori à 1,25 qui passe 78 % du temps a une avance de −2 points : il perd de l'argent malgré la réussite.
 *    Statistique t = avance moyenne / (écart type / √n) : au-delà de 3, le hasard explique mal le résultat.
 *    Pronos nécessaires pour le prouver (test unilatéral à 99 %) : n = (2,33 × écart type / avance)².
 */

export interface ScoreLeg {
  matchId: string | null;
  market: string;
  selection: string;
  odds: number;
  result: string | null;
  /** probabilité annoncée par le Lab */
  estimatedProbability: number | null;
  marketProb: number | null;
  modelProb: number | null;
  closingOdds: number | null;
  /** option du catalogue sans cote relevée : sa cote est une cote juste, pas un prix jouable */
  unpriced?: boolean;
  createdAt: Date;
}

export interface CalibrationBin {
  /** borne basse de la tranche (0,2 = 20 à 30 %) */
  from: number;
  to: number;
  n: number;
  /** probabilité moyenne annoncée dans la tranche */
  announced: number;
  /** part de pronos passés */
  observed: number;
}

export type EvidenceLevel = "AUCUNE" | "REUSSITE" | "PROFIT" | "AVANCE" | "PROUVE";

export interface LabScore {
  n: number;
  won: number;
  brierLab: number | null;
  brierMarket: number | null;
  /** sur les pronos où le modèle a donné une probabilité */
  modelN: number;
  brierModel: number | null;
  brierMarketOnModel: number | null;
  /** 1 − Brier modèle / Brier marché (positif : le modèle prévoit mieux que les cotes) */
  skillVsMarket: number | null;
  calibration: CalibrationBin[];
  /** pronos à cote jouable */
  pricedN: number;
  /** avance moyenne : résultat − 1 / cote */
  edge: number | null;
  /** rendement à mise fixe d'une unité */
  roi: number | null;
  t: number | null;
  /** pronos nécessaires pour prouver l'avance actuelle (null si l'avance n'est pas positive) */
  needed: number | null;
  /** comparaison à la cote de clôture : (cote prise / cote de clôture − 1), moyenne */
  clv: number | null;
  clvN: number;
  level: EvidenceLevel;
}

const settled = (l: ScoreLeg) => l.result === "WON" || l.result === "LOST";
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
const brier = (pairs: [number, number][]) => mean(pairs.map(([p, y]) => (p - y) ** 2));

/** Un même prono proposé plusieurs fois (analyse relancée, autre option de la table) n'est compté qu'une fois. */
export function uniquePicks(legs: ScoreLeg[]): ScoreLeg[] {
  const seen = new Map<string, ScoreLeg>();
  [...legs].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).forEach((l, i) => {
    const key = l.matchId ? `${l.matchId}|${l.market}|${l.selection}` : `#${i}`;
    if (!seen.has(key)) seen.set(key, l);
  });
  return [...seen.values()];
}

export function calibration(pairs: [number, number][], bins = 10): CalibrationBin[] {
  const out: CalibrationBin[] = [];
  for (let k = 0; k < bins; k++) {
    // la dernière tranche inclut 100 %
    const inBin = pairs.filter(([p]) => Math.min(bins - 1, Math.floor(p * bins)) === k);
    if (!inBin.length) continue;
    out.push({ from: k / bins, to: (k + 1) / bins, n: inBin.length, announced: mean(inBin.map(([p]) => p))!, observed: mean(inBin.map(([, y]) => y))! });
  }
  return out;
}

/** Niveau de preuve, du plus faible au plus fort (17 du guide) : réussite < profit < avance avec t > 3 < battre la clôture. */
export function evidenceLevel(s: Pick<LabScore, "pricedN" | "roi" | "edge" | "t" | "clv" | "clvN">): EvidenceLevel {
  if (s.pricedN < 30 || s.edge === null) return "AUCUNE";
  if (s.t !== null && s.t >= 3 && s.edge > 0 && s.clv !== null && s.clv > 0 && s.clvN >= 30) return "PROUVE";
  if (s.t !== null && s.t >= 3 && s.edge > 0) return "AVANCE";
  if (s.roi !== null && s.roi > 0) return "PROFIT";
  return "REUSSITE";
}

export function labScore(rawLegs: ScoreLeg[]): LabScore {
  const legs = uniquePicks(rawLegs.filter(settled));
  const y = (l: ScoreLeg) => (l.result === "WON" ? 1 : 0);
  const labP = (l: ScoreLeg) => l.estimatedProbability ?? l.marketProb;
  const withLab = legs.filter((l) => labP(l) !== null).map((l) => [labP(l)!, y(l)] as [number, number]);
  const withMarket = legs.filter((l) => l.marketProb !== null);
  const both = withMarket.filter((l) => l.modelProb !== null);
  const brierModel = brier(both.map((l) => [l.modelProb!, y(l)]));
  const brierMarketOnModel = brier(both.map((l) => [l.marketProb!, y(l)]));

  const priced = legs.filter((l) => !l.unpriced && l.odds > 1);
  const excess = priced.map((l) => y(l) - 1 / l.odds);
  const edge = mean(excess);
  const sd = excess.length > 1 && edge !== null ? Math.sqrt(excess.reduce((a, x) => a + (x - edge) ** 2, 0) / (excess.length - 1)) : null;
  const t = sd && edge !== null ? edge / (sd / Math.sqrt(excess.length)) : null;
  const needed = sd && edge !== null && edge > 0 ? Math.ceil(((2.33 * sd) / edge) ** 2) : null;
  const roi = mean(priced.map((l) => (y(l) ? l.odds - 1 : -1)));
  const clvs = priced.filter((l) => l.closingOdds && l.closingOdds > 1).map((l) => l.odds / l.closingOdds! - 1);
  const clv = mean(clvs);

  const base = {
    n: legs.length,
    won: legs.filter((l) => y(l) === 1).length,
    brierLab: brier(withLab),
    brierMarket: brier(withMarket.map((l) => [l.marketProb!, y(l)])),
    modelN: both.length,
    brierModel,
    brierMarketOnModel,
    skillVsMarket: brierModel !== null && brierMarketOnModel ? 1 - brierModel / brierMarketOnModel : null,
    calibration: calibration(withLab),
    pricedN: priced.length,
    edge,
    roi,
    t,
    needed,
    clv,
    clvN: clvs.length,
  };
  return { ...base, level: evidenceLevel(base) };
}
