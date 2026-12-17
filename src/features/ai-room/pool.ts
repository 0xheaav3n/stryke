import type { TableMatch } from "@/server/agents/analyst-report";

/** Un pronostic de la table, tel que le panier de paris le connaît (pour les conseils). */
export interface PoolPick {
  matchId: string;
  matchLabel: string;
  competition: string;
  market: string;
  selection: string;
  label: string;
  odds: number;
  p: number;
  confiance: "forte" | "moyenne" | "faible";
}
/** Pronostics principaux de la table (les autres options restent à part : un seul pari par match dans un combiné). */
export const poolOf = (matches: TableMatch[]): PoolPick[] =>
  matches.flatMap((m) =>
    m.pick && !m.pick.unpriced
      ? [{ matchId: m.matchId, matchLabel: m.label, competition: m.competition, market: m.pick.market, selection: m.pick.selection, label: m.pick.label, odds: m.pick.odds, p: m.pick.p, confiance: m.confiance }]
      : [],
  );
