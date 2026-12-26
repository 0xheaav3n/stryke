/**
 * Calibrage des probabilités du Lab (fonctions pures, testées). On range les pronostics passés par tranche de
 * probabilité annoncée et on regarde combien sont passés : « quand le Lab dit 70 %, ça passe 66 % du temps ».
 * La correction suit ces taux observés, rapprochés de la probabilité annoncée tant que les cas sont peu nombreux,
 * et reste croissante (un 70 % ne peut pas valoir moins qu'un 60 %).
 */
export const EDGES = [0, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 1] as const;

/** Une tranche : nombre de cas, somme des probabilités annoncées, nombre de pronos passés. */
export interface Bin {
  n: number;
  sumP: number;
  hits: number;
}
export type Bins = Bin[];
export const emptyBins = (): Bins => EDGES.slice(1).map(() => ({ n: 0, sumP: 0, hits: 0 }));

export function binOf(p: number) {
  for (let i = EDGES.length - 2; i >= 0; i--) if (p >= EDGES[i]!) return i;
  return 0;
}

export function addPairs(bins: Bins, pairs: { p: number; hit: boolean }[], weight = 1): Bins {
  const out = bins.map((b) => ({ ...b }));
  for (const { p, hit } of pairs) {
    if (!(p > 0 && p < 1)) continue;
    const b = out[binOf(p)]!;
    b.n += weight;
    b.sumP += weight * p;
    b.hits += weight * Number(hit);
  }
  return out;
}

export const mergeBins = (a: Bins, b: Bins): Bins => a.map((x, i) => ({ n: x.n + b[i]!.n, sumP: x.sumP + b[i]!.sumP, hits: x.hits + b[i]!.hits }));

/** cas « fictifs » au niveau annoncé : sous ~100 cas, une tranche ne s'éloigne guère de ce qu'annonçait le Lab */
export const PRIOR_N = 100;

export interface CalPoint {
  /** probabilité annoncée moyenne de la tranche */
  said: number;
  /** taux observé (brut) */
  seen: number;
  /** valeur corrigée retenue */
  fixed: number;
  n: number;
}

/** Courbe de calibrage : un point par tranche assez fournie, valeurs corrigées croissantes (regroupement des voisins). */
export function fitCurve(bins: Bins, minN = 20): CalPoint[] {
  const pts = bins
    .filter((b) => b.n >= minN)
    .map((b) => {
      const said = b.sumP / b.n;
      return { said, seen: b.hits / b.n, fixed: (b.hits + PRIOR_N * said) / (b.n + PRIOR_N), n: b.n };
    });
  // regroupement des voisins qui se croisent (moyenne pondérée), pour garder une courbe croissante
  const blocks = pts.map((p) => ({ v: p.fixed, w: p.n + PRIOR_N, k: 1 }));
  for (let i = 0; i < blocks.length - 1; ) {
    if (blocks[i]!.v > blocks[i + 1]!.v) {
      const a = blocks[i]!, b = blocks[i + 1]!;
      blocks.splice(i, 2, { v: (a.v * a.w + b.v * b.w) / (a.w + b.w), w: a.w + b.w, k: a.k + b.k });
      if (i > 0) i--;
    } else i++;
  }
  const fixed = blocks.flatMap((b) => Array.from({ length: b.k }, () => b.v));
  return pts.map((p, i) => ({ ...p, fixed: fixed[i]! }));
}

/**
 * Probabilité corrigée : interpolation entre les points de la courbe ; aux extrémités, l'écart du point le plus proche
 * est reporté. Sans courbe : inchangée. Bornée à [0,02 ; 0,98].
 */
export function calibrate(p: number, curve: CalPoint[]): number {
  if (!curve.length || !(p > 0 && p < 1)) return p;
  let out: number;
  if (p <= curve[0]!.said) out = p + (curve[0]!.fixed - curve[0]!.said);
  else if (p >= curve.at(-1)!.said) out = p + (curve.at(-1)!.fixed - curve.at(-1)!.said);
  else {
    const i = curve.findIndex((c) => c.said > p);
    const a = curve[i - 1]!, b = curve[i]!;
    const t = (p - a.said) / (b.said - a.said);
    out = p + (1 - t) * (a.fixed - a.said) + t * (b.fixed - b.said);
  }
  return Math.min(0.98, Math.max(0.02, out));
}

/** Plus grand écart corrigé (en points) : sert à dire « le Lab était trop sûr de lui sur… ». */
export function biggestShift(curve: CalPoint[]) {
  return curve.reduce<CalPoint | null>((best, c) => (!best || Math.abs(c.fixed - c.said) > Math.abs(best.fixed - best.said) ? c : best), null);
}
