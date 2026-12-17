import { FAMILIES, familyOf, settleMarket, type Family } from "@/features/bankroll/markets";
import { DC_RHO, devig, tau } from "./quant-engine";

/*
 * Catalogue des pronostics d'avant-match (hors direct) : toutes les probabilités d'un match, marché par marché,
 * tirées d'une seule grille de scores. La grille est calée sur les cotes des bookmakers (1X2, et plus/moins 2,5 buts
 * si coté) : les marchés sans cote héritent ainsi de l'avis du marché, pas seulement du modèle de buts.
 * Mi-temps : 45 % des buts attendus en 1re période, 55 % en 2de (moyenne observée dans les grands championnats).
 *
 * Fonctions pures, testées.
 */

const N = 10;
const FIRST_HALF = 0.45;

export interface CatEntry {
  family: Family;
  market: string;
  selection: string;
  p: number;
}

/** Les buts attendus de chaque équipe et leur origine. */
export interface Lambdas {
  home: number;
  away: number;
  source: "marché" | "modèle";
}

function pmf(l: number, n = N) {
  const out = [Math.exp(-l)];
  for (let k = 1; k <= n; k++) out.push((out[k - 1]! * l) / k);
  return out;
}

/**
 * Grille des scores, normalisée : deux lois de Poisson avec la correction de Dixon-Coles sur les petits scores
 * (0-0, 1-0, 0-1, 1-1), mal décrits quand on suppose les deux équipes indépendantes. `rho` = 0 : indépendance.
 */
export function grid(lh: number, la: number, n = N, rho = DC_RHO): number[][] {
  const a = pmf(lh, n), b = pmf(la, n);
  const g = a.map((x, i) => b.map((y, j) => Math.max(0, x * y * tau(i, j, lh, la, rho))));
  const s = g.flat().reduce((u, v) => u + v, 0);
  return g.map((r) => r.map((v) => v / s));
}

const sum = (g: number[][], f: (i: number, j: number) => boolean) => {
  let p = 0;
  g.forEach((r, i) => r.forEach((v, j) => (f(i, j) ? (p += v) : 0)));
  return p;
};

/** Probabilités sans marge des cotes : 1X2 complet, plus/moins 2,5 si présent. */
export function marketTargets(quotes: { market: string; selection: string; price: number; avgPrice?: number | null }[]) {
  const q = (m: string, s: string) => quotes.find((x) => x.market === m && x.selection === s);
  const price = (x: { price: number; avgPrice?: number | null }) => x.avgPrice ?? x.price;
  const h = q("1X2", "1"), d = q("1X2", "X"), a = q("1X2", "2");
  if (!h || !d || !a) return null;
  const [p1, pX, p2] = devig([h, d, a].map(price)).probs as [number, number, number];
  const o = q("Plus/Moins 2,5", "Plus de 2,5"), u = q("Plus/Moins 2,5", "Moins de 2,5");
  const over = o && u ? devig([price(o), price(u)]).probs[0]! : null;
  return { p1, pX, p2, over25: over };
}

/**
 * Buts attendus qui reproduisent au mieux les probabilités du marché (1X2 et, si coté, plus/moins 2,5).
 * Recherche en deux passes (pas de 0,05 puis 0,01) : rapide et sans dépendance.
 */
export function fitLambdas(t: { p1: number; pX: number; p2: number; over25: number | null }): { home: number; away: number } {
  const err = (lh: number, la: number) => {
    const g = grid(lh, la, 8);
    const p1 = sum(g, (i, j) => i > j), pX = sum(g, (i, j) => i === j);
    let e = (p1 - t.p1) ** 2 + (pX - t.pX) ** 2 + (1 - p1 - pX - t.p2) ** 2;
    if (t.over25 !== null) e += (sum(g, (i, j) => i + j > 2.5) - t.over25) ** 2;
    return e;
  };
  let best = { home: 1.4, away: 1.1, e: Infinity };
  for (let lh = 0.2; lh <= 4; lh += 0.05)
    for (let la = 0.2; la <= 4; la += 0.05) {
      const e = err(lh, la);
      if (e < best.e) best = { home: lh, away: la, e };
    }
  const c = { ...best };
  for (let lh = c.home - 0.05; lh <= c.home + 0.05; lh += 0.01)
    for (let la = c.away - 0.05; la <= c.away + 0.05; la += 0.01) {
      if (lh <= 0.05 || la <= 0.05) continue;
      const e = err(lh, la);
      if (e < best.e) best = { home: lh, away: la, e };
    }
  return { home: Math.round(best.home * 100) / 100, away: Math.round(best.away * 100) / 100 };
}

const line = (x: number) => String(x).replace(".", ",");
const OU_MATCH = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5];

/** Toutes les probabilités d'avant-match d'un match, à partir des buts attendus. */
export function catalogue(lh: number, la: number): CatEntry[] {
  const ft = grid(lh, la);
  const h1 = grid(lh * FIRST_HALF, la * FIRST_HALF, 7);
  const h2 = grid(lh * (1 - FIRST_HALF), la * (1 - FIRST_HALF), 7);
  const out: CatEntry[] = [];
  const add = (market: string, selection: string, p: number) => out.push({ family: familyOf(market)!, market, selection, p });
  const p1 = sum(ft, (i, j) => i > j), pX = sum(ft, (i, j) => i === j), p2 = 1 - p1 - pX;

  // Résultat
  add("1X2", "1", p1);
  add("1X2", "X", pX);
  add("1X2", "2", p2);
  add("Double chance", "1X", p1 + pX);
  add("Double chance", "X2", pX + p2);
  add("Double chance", "12", p1 + p2);
  // remboursé si nul : probabilité « effective » (la cote juste vaut 1/p)
  if (pX < 1) {
    add("Remboursé si nul", "1", p1 / (1 - pX));
    add("Remboursé si nul", "2", p2 / (1 - pX));
  }

  // Mi-temps : périodes indépendantes ; la fin du match = 1re + 2de période
  const r = (i: number, j: number) => (i > j ? "1" : i < j ? "2" : "X");
  const htft = new Map<string, number>();
  let more1 = 0, more2 = 0, same = 0;
  const ht1Both = { "1": 0, "2": 0 };
  h1.forEach((row, a) =>
    row.forEach((v, b) =>
      h2.forEach((row2, c) =>
        row2.forEach((w, d) => {
          const p = v * w;
          const k = `${r(a, b)}/${r(a + c, b + d)}`;
          htft.set(k, (htft.get(k) ?? 0) + p);
          if (a + b > c + d) more1 += p;
          else if (a + b < c + d) more2 += p;
          else same += p;
          if (a > 0 && c > 0) ht1Both["1"] += p;
          if (b > 0 && d > 0) ht1Both["2"] += p;
        }),
      ),
    ),
  );
  for (const s of ["1", "X", "2"]) add("Mi-temps", s, sum(h1, (i, j) => r(i, j) === s));
  for (const s of ["1", "X", "2"]) add("2e mi-temps", s, sum(h2, (i, j) => r(i, j) === s));
  // les deux périodes composées ne retrouvent pas exactement la grille du match (correction des petits scores) :
  // on recale chaque résultat final sur celui de la grille du match, pour des marchés cohérents entre eux
  const ftOf = { "1": p1, X: pX, "2": p2 } as Record<string, number>;
  for (const b of ["1", "X", "2"]) {
    const tot = ["1", "X", "2"].reduce((u, a) => u + (htft.get(`${a}/${b}`) ?? 0), 0);
    if (tot > 0) for (const a of ["1", "X", "2"]) htft.set(`${a}/${b}`, ((htft.get(`${a}/${b}`) ?? 0) * ftOf[b]!) / tot);
  }
  for (const a of ["1", "X", "2"]) for (const b of ["1", "X", "2"]) add("Mi-temps/Fin", `${a}/${b}`, htft.get(`${a}/${b}`) ?? 0);
  for (const l of [0.5, 1.5]) {
    const o1 = sum(h1, (i, j) => i + j > l), o2 = sum(h2, (i, j) => i + j > l);
    add("Buts 1re mi-temps", `Plus de ${line(l)}`, o1);
    add("Buts 1re mi-temps", `Moins de ${line(l)}`, 1 - o1);
    add("Buts 2e mi-temps", `Plus de ${line(l)}`, o2);
    add("Buts 2e mi-temps", `Moins de ${line(l)}`, 1 - o2);
  }
  add("Mi-temps la plus prolifique", "1", more1);
  add("Mi-temps la plus prolifique", "2", more2);
  add("Mi-temps la plus prolifique", "X", same);
  for (let i = 0; i <= 2; i++) for (let j = 0; j <= 2; j++) add("Score mi-temps", `${i}-${j}`, h1[i]![j]!);

  // Buts du match
  for (const l of OU_MATCH) {
    const o = sum(ft, (i, j) => i + j > l);
    add(`Plus/Moins ${line(l)}`, `Plus de ${line(l)}`, o);
    add(`Plus/Moins ${line(l)}`, `Moins de ${line(l)}`, 1 - o);
  }
  for (let k = 0; k <= 4; k++) add("Nombre de buts", String(k), sum(ft, (i, j) => i + j === k));
  add("Nombre de buts", "5+", sum(ft, (i, j) => i + j >= 5));
  for (const [lo, hi] of [[0, 1], [2, 3], [4, 5]] as const) add("Tranche de buts", `${lo}-${hi}`, sum(ft, (i, j) => i + j >= lo && i + j <= hi));
  add("Tranche de buts", "6+", sum(ft, (i, j) => i + j >= 6));

  // Buts des équipes
  const btts = sum(ft, (i, j) => i > 0 && j > 0);
  add("Les deux équipes marquent", "Oui", btts);
  add("Les deux équipes marquent", "Non", 1 - btts);
  add("Équipe marque", "1", sum(ft, (i) => i > 0));
  add("Équipe marque", "2", sum(ft, (_, j) => j > 0));
  add("Aucun but", "Oui", ft[0]![0]!);
  add("Sans encaisser", "1", sum(ft, (_, j) => j === 0));
  add("Sans encaisser", "2", sum(ft, (i) => i === 0));
  add("Gagne sans encaisser", "1", sum(ft, (i, j) => i > 0 && j === 0));
  add("Gagne sans encaisser", "2", sum(ft, (i, j) => j > 0 && i === 0));
  add("Marque dans les deux mi-temps", "1", ht1Both["1"]);
  add("Marque dans les deux mi-temps", "2", ht1Both["2"]);
  for (const l of [0.5, 1.5, 2.5]) {
    const oh = sum(ft, (i) => i > l), oa = sum(ft, (_, j) => j > l);
    add("Buts domicile", `Plus de ${line(l)}`, oh);
    add("Buts domicile", `Moins de ${line(l)}`, 1 - oh);
    add("Buts extérieur", `Plus de ${line(l)}`, oa);
    add("Buts extérieur", `Moins de ${line(l)}`, 1 - oa);
  }

  // Scores et écarts
  let other = 1;
  for (let i = 0; i <= 4; i++)
    for (let j = 0; j <= 4; j++) {
      add("Score exact", `${i}-${j}`, ft[i]![j]!);
      other -= ft[i]![j]!;
    }
  add("Score exact", "Autre", Math.max(0, other));
  for (const s of ["1", "2"] as const) {
    const d = (i: number, j: number) => (s === "1" ? i - j : j - i);
    add("Écart", `${s}:1`, sum(ft, (i, j) => d(i, j) === 1));
    add("Écart", `${s}:2`, sum(ft, (i, j) => d(i, j) === 2));
    add("Écart", `${s}:3+`, sum(ft, (i, j) => d(i, j) >= 3));
  }
  add("Écart", "X", pX);

  // Combinés du même match (corrélation exacte : même grille)
  for (const l of [1.5, 2.5, 3.5])
    for (const side of ["Plus", "Moins"] as const) {
      const g = (i: number, j: number) => (side === "Plus" ? i + j > l : i + j < l);
      for (const x of ["1", "X", "2"]) add("Résultat + buts", `${x}|${side} de ${line(l)}`, sum(ft, (i, j) => r(i, j) === x && g(i, j)));
      for (const dc of ["1X", "X2", "12"]) add("Double chance + buts", `${dc}|${side} de ${line(l)}`, sum(ft, (i, j) => dc.includes(r(i, j)) && g(i, j)));
    }
  for (const x of ["1", "X", "2"])
    for (const b of ["Oui", "Non"]) add("Résultat + les deux marquent", `${x}|${b}`, sum(ft, (i, j) => r(i, j) === x && (i > 0 && j > 0) === (b === "Oui")));

  return out;
}

/** Clé d'une sélection. */
export const keyOf = (e: { market: string; selection: string }) => `${e.market}|${e.selection}`;

/**
 * Options sans cote relevée, proposées à la table à côté des paris cotés : plausibles (30 à 83 %, soit une cote juste
 * d'au moins 1,20), variées (une par marché, deux par famille), jamais un marché déjà coté.
 */
export function unpricedOptions(entries: CatEntry[], priced: Set<string>, max = 8): CatEntry[] {
  const pricedMarkets = new Set([...priced].map((k) => k.split("|")[0]!));
  const ok = entries
    .filter((e) => !pricedMarkets.has(e.market) && e.p >= 0.3 && e.p <= 1 / 1.2 && e.selection !== "Autre")
    .sort((a, b) => b.p - a.p);
  const markets = new Set<string>();
  const fam = new Map<string, number>();
  const out: CatEntry[] = [];
  for (const e of ok) {
    if (markets.has(e.market) || (fam.get(e.family) ?? 0) >= 2) continue;
    markets.add(e.market);
    fam.set(e.family, (fam.get(e.family) ?? 0) + 1);
    out.push(e);
    if (out.length >= max) break;
  }
  return out;
}

/** Résumé par famille (pour l'écran « Toutes les probabilités ») : sélections de 3 % ou plus, les plus probables d'abord. */
export function byFamily(entries: CatEntry[]): { family: Family; items: CatEntry[] }[] {
  return FAMILIES.map((family) => ({ family, items: entries.filter((e) => e.family === family && e.p >= 0.03) })).filter((f) => f.items.length);
}

/** Probabilité que deux sélections du même match gagnent ensemble (mêmes buts attendus, mi-temps comprises). */
export function jointProbability(lh: number, la: number, a: { market: string; selection: string }, b: { market: string; selection: string }) {
  const h1 = grid(lh * FIRST_HALF, la * FIRST_HALF, 7);
  const h2 = grid(lh * (1 - FIRST_HALF), la * (1 - FIRST_HALF), 7);
  let both = 0, pa = 0, pb = 0;
  h1.forEach((row, x) =>
    row.forEach((v, y) =>
      h2.forEach((row2, z) =>
        row2.forEach((w, t) => {
          const p = v * w;
          const ft = { h: x + z, a: y + t }, ht = { h: x, a: y };
          const wa = settleMarket(a.market, a.selection, ft, ht) === "WON" || legacyWin(a, ft);
          const wb = settleMarket(b.market, b.selection, ft, ht) === "WON" || legacyWin(b, ft);
          if (wa) pa += p;
          if (wb) pb += p;
          if (wa && wb) both += p;
        }),
      ),
    ),
  );
  return { both, pa, pb };
}

/** Marchés historiques (hors catalogue partagé) : 1X2, double chance, les deux marquent, plus/moins. */
function legacyWin(s: { market: string; selection: string }, ft: { h: number; a: number }) {
  const r = ft.h > ft.a ? "1" : ft.h < ft.a ? "2" : "X";
  if (s.market === "1X2") return s.selection === r;
  if (s.market === "Double chance") return s.selection.includes(r);
  if (s.market === "Les deux équipes marquent") return (ft.h > 0 && ft.a > 0) === (s.selection === "Oui");
  const m = /^(Plus|Moins) de (\d+(?:[.,]5))$/.exec(s.selection);
  if (s.market.startsWith("Plus/Moins") && m) {
    const l = Number(m[2]!.replace(",", "."));
    return m[1] === "Plus" ? ft.h + ft.a > l : ft.h + ft.a < l;
  }
  return false;
}

/**
 * Une autre option a sa place à côté du pronostic principal si elle n'est ni contradictoire (les deux ne peuvent
 * presque jamais gagner ensemble) ni une simple variante (l'une entraîne presque toujours l'autre).
 */
export function compatible(lh: number, la: number, a: { market: string; selection: string }, b: { market: string; selection: string }) {
  const { both, pa, pb } = jointProbability(lh, la, a, b);
  const small = Math.min(pa, pb);
  if (small <= 0) return true; // marché non simulable : on laisse passer
  return both / small >= 0.05 && both / small <= 0.97;
}
