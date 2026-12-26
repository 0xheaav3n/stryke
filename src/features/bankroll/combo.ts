import { marketLabel, settleMarket } from "./markets";

/**
 * Règles des paris combinés (et simples, qui sont des combinés d'une sélection).
 * - Une sélection perdue  → combiné perdu.
 * - Une sélection en attente (et aucune perdue) → combiné en attente.
 * - Toutes remboursées → combiné remboursé.
 * - Sinon gagné, à la cote effective = produit des cotes des sélections gagnées
 *   (une sélection remboursée compte pour 1).
 */
export type LegStatus = "PENDING" | "WON" | "LOST" | "VOID";
export const LEG_STATUSES: LegStatus[] = ["PENDING", "WON", "LOST", "VOID"];

export interface LegLike {
  odds: number;
  status: LegStatus | string;
}

export const MAX_LEGS = 12;
export const MAX_TOTAL_ODDS = 10_000;

export function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export function totalOdds(legs: { odds: number }[]) {
  return round2(legs.reduce((p, l) => p * l.odds, 1));
}

export function resolveLegs(legs: LegLike[]): { status: "PENDING" | "WON" | "LOST" | "VOID"; effectiveOdds: number | null } {
  if (legs.length === 0) return { status: "PENDING", effectiveOdds: null };
  if (legs.some((l) => l.status === "LOST")) return { status: "LOST", effectiveOdds: null };
  if (legs.some((l) => l.status === "PENDING")) return { status: "PENDING", effectiveOdds: null };
  if (legs.every((l) => l.status === "VOID")) return { status: "VOID", effectiveOdds: 1 };
  return { status: "WON", effectiveOdds: round2(legs.reduce((p, l) => p * (l.status === "WON" ? l.odds : 1), 1)) };
}

/** Probabilité implicite d'un combiné, marge comprise : produit des 1/cote. Sert à montrer l'effet cumulé de la marge. */
export function impliedProbability(legs: { odds: number }[]) {
  return legs.reduce((p, l) => p / l.odds, 1);
}

/** Libellé lisible d'une sélection : « 1 » sur « A – B » devient « A », « X » devient « Nul ». */
export function legPick(matchLabel: string, market: string, selection: string) {
  const cat = marketLabel(matchLabel, market, selection);
  if (cat) return cat;
  // « Plus/Moins 3,5 » + « Plus de 3,5 » → « Plus de 3,5 buts »
  if (/^(plus|moins) de [\d.,]+$/i.test(selection.trim())) return `${selection.trim()} buts`;
  const [home, away] = matchLabel.split(" – ");
  if (market === "Buteur") return `${selection} buteur`;
  if (market === "Tir cadré") return `${selection} : 1 tir cadré ou plus`;
  if (market === "Double chance") return selection === "1X" ? `${home} ou nul` : selection === "X2" ? `${away} ou nul` : selection === "12" ? "Pas de match nul" : `Double chance ${selection}`;
  if (market === "Les deux équipes marquent") return selection === "Oui" ? "Les deux équipes marquent" : selection === "Non" ? "Au moins une équipe ne marque pas" : `${market} ${selection}`;
  if (market !== "1X2") return `${market} ${selection}`;
  if (selection === "1") return home ?? selection;
  if (selection === "2") return away ?? selection;
  if (selection === "X") return "Match nul";
  return selection;
}

/**
 * Résultat d'une sélection à partir du score final (temps réglementaire).
 * Renvoie null quand le marché ne peut pas être réglé avec le seul score : la sélection reste à régler à la main.
 */
export function settleByScore(market: string, selection: string, home: number, away: number, ht: { h: number; a: number } | null = null): "WON" | "LOST" | null {
  const cat = settleMarket(market, selection, { h: home, a: away }, ht);
  if (cat) return cat;
  const total = home + away;
  const res = home > away ? "1" : home < away ? "2" : "X";
  const win = (b: boolean) => (b ? "WON" : "LOST");
  if (market === "1X2" && ["1", "X", "2"].includes(selection)) return win(selection === res);
  if (market === "Double chance" && ["1X", "X2", "12"].includes(selection)) return win(selection.includes(res));
  if (market === "Les deux équipes marquent" && (selection === "Oui" || selection === "Non")) return win((home > 0 && away > 0) === (selection === "Oui"));
  const ou = /^(Plus|Moins) de (\d+(?:[.,]5)?)$/.exec(selection);
  if (market.startsWith("Plus/Moins") && ou) {
    const line = Number(ou[2].replace(",", "."));
    if (Number.isInteger(line)) return null; // ligne entière : remboursement possible, réglage manuel
    return win(ou[1] === "Plus" ? total > line : total < line);
  }
  return null;
}
