/**
 * Risque de la bankroll :
 *  - exposition : un même match présent dans plusieurs tickets en attente (ils gagnent ou perdent ensemble) ;
 *  - simulation (Monte-Carlo) des prochains paris, avec les mises et les cotes habituelles et des cotes justes
 *    (aucune avance, marge du bookmaker comprise) : ce que le seul hasard peut faire au capital.
 */

export interface RiskBet {
  status: string;
  stake: number;
  odds: number;
  freebet?: boolean | null;
  isDemo?: boolean | null;
  matchLabel: string;
  legs?: { matchLabel: string; status?: string }[] | null;
}

const key = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export interface Exposure {
  match: string;
  tickets: number;
  /** argent engagé (hors freebets) dans ces tickets */
  stake: number;
}

/** Matchs présents dans au moins deux tickets en attente (sélections encore en jeu). */
export function exposures(bets: RiskBet[]): Exposure[] {
  const acc = new Map<string, Exposure>();
  for (const b of bets) {
    if (b.status !== "PENDING" || b.isDemo) continue;
    const labels = b.legs?.length ? b.legs.filter((l) => !l.status || l.status === "PENDING").map((l) => l.matchLabel) : [b.matchLabel];
    for (const m of new Set(labels.map((l) => l.trim()))) {
      const k = key(m);
      if (!k) continue;
      const e = acc.get(k) ?? { match: m, tickets: 0, stake: 0 };
      e.tickets++;
      e.stake += b.freebet ? 0 : b.stake;
      acc.set(k, e);
    }
  }
  return [...acc.values()].filter((e) => e.tickets >= 2).sort((a, b) => b.tickets - a.tickets || b.stake - a.stake);
}

/** Marge moyenne d'un bookmaker français par sélection (environ 5 %) : un combiné de 3 la paie trois fois. */
export const LEG_MARGIN = 0.05;

export interface Simulation {
  bets: number;
  runs: number;
  /** profil utilisé : nombre de paris réglés, mise moyenne, part moyenne du capital misée */
  sample: number;
  avgStake: number;
  stakeShare: number;
  /** capital final : médiane et 10e centile (1 fois sur 10, pire que ça) */
  medianEnd: number;
  p10End: number;
  /** plus forte baisse depuis un sommet, en part du capital : médiane et 90e centile */
  medianDrawdown: number;
  p90Drawdown: number;
  /** probabilité de passer au moins une fois sous la moitié du capital de départ */
  halfLoss: number;
  /** espérance par euro misé de ce profil sans avance (perte due à la marge) */
  expectedYield: number;
}

/** Générateur pseudo-aléatoire reproductible (même page à chaque affichage). */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))]!;
};

/** Chance de gain sans avance : celle payée par la cote, moins la marge de chaque sélection. */
export const fairWinProb = (odds: number, legs: number) => Math.min(1, 1 / (odds * (1 + LEG_MARGIN) ** Math.max(1, legs)));

export function simulate(history: RiskBet[], capital: number, opts: { bets?: number; runs?: number; seed?: number } = {}): Simulation | null {
  const n = opts.bets ?? 30;
  const runs = opts.runs ?? 2000;
  const profile = history.filter((b) => (b.status === "WON" || b.status === "LOST") && !b.freebet && !b.isDemo && b.stake > 0 && b.odds > 1);
  if (profile.length < 5 || !(capital > 0)) return null;
  const rnd = mulberry32(opts.seed ?? 20261218);
  const shape = profile.map((b) => ({ stake: b.stake, odds: b.odds, p: fairWinProb(b.odds, b.legs?.length || 1) }));
  const ends: number[] = [];
  const dds: number[] = [];
  let half = 0;
  for (let r = 0; r < runs; r++) {
    let c = capital, peak = capital, dd = 0, hitHalf = false;
    for (let i = 0; i < n && c >= 0.01; i++) {
      const b = shape[Math.floor(rnd() * shape.length)]!;
      const stake = Math.min(b.stake, c);
      c += rnd() < b.p ? stake * (b.odds - 1) : -stake;
      peak = Math.max(peak, c);
      dd = Math.max(dd, (peak - c) / peak);
      if (c < capital / 2) hitHalf = true;
    }
    ends.push(c);
    dds.push(dd);
    if (hitHalf) half++;
  }
  const avgStake = shape.reduce((a, b) => a + b.stake, 0) / shape.length;
  return {
    bets: n,
    runs,
    sample: profile.length,
    avgStake,
    stakeShare: avgStake / capital,
    medianEnd: quantile(ends, 0.5),
    p10End: quantile(ends, 0.1),
    medianDrawdown: quantile(dds, 0.5),
    p90Drawdown: quantile(dds, 0.9),
    halfLoss: half / runs,
    expectedYield: shape.reduce((a, b) => a + b.p * b.odds - 1, 0) / shape.length,
  };
}
