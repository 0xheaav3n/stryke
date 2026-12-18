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
  t: number;
  label: string;
  capital: number;
}

/** Évolution du capital, un point par pari réglé (gagné, perdu, remboursé), dans l'ordre de règlement. */
export function capitalTimeline(initialCapital: number, bets: BetLike[], start: Date): CapitalPoint[] {
  const settled = bets
    .filter((b) => b.settledAt && (b.status === "WON" || b.status === "LOST" || b.status === "VOID"))
    .sort((a, b) => a.settledAt!.getTime() - b.settledAt!.getTime());
  let capital = initialCapital;
  const points: CapitalPoint[] = [{ t: start.getTime(), label: "Départ", capital }];
  for (const b of settled) {
    capital = round2(capital + betProfit(b));
    points.push({ t: b.settledAt!.getTime(), label: `${b.market}`, capital });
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
