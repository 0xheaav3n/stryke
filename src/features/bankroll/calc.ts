import type { BetStatus } from "./constants";

export interface BetLike {
  odds: number;
  /** Cote effective au règlement (combinés avec sélections remboursées). */
  settledOdds?: number | null;
  stake: number;
  /** Complément au gain d'un pari gagné (boost du bookmaker, arrondi de la cote), pour retrouver ses gains exacts. */
  bonus?: number | null;
  /** Freebet : mise offerte par le bookmaker, ni perdue ni comptée dans les montants misés. */
  freebet?: boolean | null;
  status: BetStatus | string;
  competition: string;
  market: string;
  agentId: string | null;
  placedAt: Date;
  settledAt: Date | null;
}

/**
 * Résultat net d'un pari réglé.
 * Gagné : mise × (cote − 1) + bonus éventuel. Perdu : −mise. Remboursé / annulé / en attente : 0.
 * Freebet : même gain (le bookmaker ne rend pas la mise offerte), et rien de perdu.
 */
export function betProfit(b: Pick<BetLike, "odds" | "stake" | "status" | "settledOdds" | "bonus" | "freebet">): number {
  if (b.status === "WON") return round2(b.stake * ((b.settledOdds ?? b.odds) - 1) + (b.bonus ?? 0));
  if (b.status === "LOST") return b.freebet ? 0 : -b.stake;
  // ticket clos par cashout : enregistré « remboursé », avec l'écart entre montant récupéré et mise
  if (b.status === "VOID") return round2(b.bonus ?? 0);
  return 0;
}

export function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export interface BankrollSummary {
  initialCapital: number;
  currentCapital: number;
  profit: number;
  /** Bénéfice / capital initial. */
  roi: number | null;
  /** Bénéfice / montant misé sur les paris décidés (gagnés + perdus). */
  yield: number | null;
  /** Gagnés / (gagnés + perdus). */
  hitRate: number | null;
  totalBets: number;
  pending: number;
  pendingStake: number;
  won: number;
  lost: number;
  void: number;
  cancelled: number;
  turnover: number;
  grossWins: number;
  grossLosses: number;
}

export function summarize(initialCapital: number, bets: BetLike[]): BankrollSummary {
  let profit = 0, turnover = 0, grossWins = 0, grossLosses = 0, pendingStake = 0;
  let won = 0, lost = 0, voids = 0, cancelled = 0, pending = 0;
  for (const b of bets) {
    const p = betProfit(b);
    const own = b.freebet ? 0 : b.stake; // une mise offerte n'est ni misée ni engagée
    profit += p;
    switch (b.status) {
      case "WON": won++; turnover += own; grossWins += p; break;
      case "LOST": lost++; turnover += own; grossLosses += -p; break;
      case "VOID": voids++; break;
      case "CANCELLED": cancelled++; break;
      case "PENDING": pending++; pendingStake += own; break;
    }
  }
  const decided = won + lost;
  return {
    initialCapital,
    currentCapital: round2(initialCapital + profit),
    profit: round2(profit),
    roi: initialCapital > 0 ? profit / initialCapital : null,
    yield: turnover > 0 ? profit / turnover : null,
    hitRate: decided > 0 ? won / decided : null,
    totalBets: bets.length,
    pending,
    pendingStake: round2(pendingStake),
    won,
    lost,
    void: voids,
    cancelled,
    turnover: round2(turnover),
    grossWins: round2(grossWins),
    grossLosses: round2(grossLosses),
  };
}

export interface BreakdownRow {
  key: string;
  bets: number;
  decided: number;
  won: number;
  staked: number;
  profit: number;
  yield: number | null;
  hitRate: number | null;
}

/** Statistiques par dimension (compétition, marché, agent). Seuls les paris décidés comptent pour le yield. */
export function breakdown(bets: BetLike[], keyOf: (b: BetLike) => string): BreakdownRow[] {
  const map = new Map<string, BreakdownRow>();
  for (const b of bets) {
    if (b.status === "CANCELLED") continue;
    const key = keyOf(b);
    const row = map.get(key) ?? { key, bets: 0, decided: 0, won: 0, staked: 0, profit: 0, yield: null, hitRate: null };
    row.bets++;
    if (b.status === "WON" || b.status === "LOST") {
      row.decided++;
      row.staked += b.freebet ? 0 : b.stake;
      if (b.status === "WON") row.won++;
    }
    row.profit = round2(row.profit + betProfit(b));
    map.set(key, row);
  }
  return [...map.values()]
    .map((r) => ({
      ...r,
      staked: round2(r.staked),
      yield: r.staked > 0 ? r.profit / r.staked : null,
      hitRate: r.decided > 0 ? r.won / r.decided : null,
    }))
    .sort((a, b) => b.profit - a.profit);
}

export interface CapitalPoint {
  /** midi (UTC) du jour, pour un axe proportionnel aux dates */
  t: number;
  label: string;
  capital: number;
  /** paris réglés ce jour-là */
  bets: number;
  /** résultat net du jour */
  dayProfit: number;
}

const DAY_MS = 86400_000;
/** Jour calendaire à Paris (AAAA-MM-JJ). */
export function parisDay(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
const noonOf = (day: string) => {
  const [y, m, dd] = day.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, dd, 12);
};

/**
 * Évolution du capital jour par jour : un point par jour où des paris ont été réglés (capital en fin de journée),
 * précédé du capital de départ la veille du premier. `when` donne la date d'un pari (par défaut son règlement) :
 * le service y met la date des matchs quand elle est connue, plutôt que le moment où le résultat a été saisi.
 */
export function capitalTimeline(initialCapital: number, bets: BetLike[], start: Date, when: (b: BetLike) => Date | null = (b) => b.settledAt): CapitalPoint[] {
  const byDay = new Map<string, { profit: number; bets: number }>();
  for (const b of bets) {
    if (b.status !== "WON" && b.status !== "LOST" && b.status !== "VOID") continue;
    const at = when(b) ?? b.settledAt ?? b.placedAt;
    const key = parisDay(at);
    const row = byDay.get(key) ?? { profit: 0, bets: 0 };
    row.profit += betProfit(b);
    row.bets++;
    byDay.set(key, row);
  }
  const days = [...byDay.keys()].sort();
  const first = days.length ? noonOf(days[0]!) - DAY_MS : noonOf(parisDay(start));
  let capital = initialCapital;
  const points: CapitalPoint[] = [{ t: first, label: "Départ", capital, bets: 0, dayProfit: 0 }];
  for (const day of days) {
    const r = byDay.get(day)!;
    capital = round2(capital + r.profit);
    points.push({ t: noonOf(day), label: day, capital, bets: r.bets, dayProfit: round2(r.profit) });
  }
  return points;
}

/**
 * Pronostics justes, sélection par sélection : chaque sélection d'un combiné compte pour elle-même,
 * qu'importe le résultat du combiné. Un pari simple compte pour une sélection. Remboursées, annulées et en attente : ignorées.
 */
export function pickRecord(bets: { status: string; legs?: { status: string }[] | null }[]) {
  let right = 0, wrong = 0;
  for (const b of bets) {
    if (b.status === "CANCELLED") continue;
    const picks = b.legs?.length ? b.legs.map((l) => l.status) : [b.status];
    for (const s of picks) {
      if (s === "WON") right++;
      else if (s === "LOST") wrong++;
    }
  }
  return { right, wrong, rate: right + wrong > 0 ? right / (right + wrong) : null };
}
