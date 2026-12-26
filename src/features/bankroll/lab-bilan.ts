/**
 * Bilan du Lab affiché dans la Bankroll (partie pure, testée) : pronostics réglés sur 7 jours, 30 jours et la saison,
 * part de pronostics passés, rentabilité à mise fixe (1 € par pronostic, cotes jouables seulement) et détail par type
 * de pari.
 */
export interface LabLeg {
  market: string;
  odds: number;
  result: "WON" | "LOST";
  createdAt: Date;
  /** cote juste du Lab sans cote relevée : comptée dans la réussite, pas dans la rentabilité */
  unpriced?: boolean;
}

export interface BilanLine {
  n: number;
  won: number;
  /** part de pronostics passés (0 à 1), null sans pronostic */
  rate: number | null;
  /** gain moyen par euro misé, null sans pronostic à cote jouable */
  roi: number | null;
}

export const BET_TYPES = ["Résultat", "Buts", "Les deux marquent", "Buteur", "Autres"] as const;
export type BetType = (typeof BET_TYPES)[number];

export function betType(market: string): BetType {
  if (market === "1X2" || market === "Double chance" || market.startsWith("Handicap") || market === "Remboursé si nul") return "Résultat";
  if (market.startsWith("Plus/Moins") || market.includes("buts")) return "Buts";
  if (market === "Les deux équipes marquent") return "Les deux marquent";
  if (market === "Buteur") return "Buteur";
  return "Autres";
}

export function bilanLine(legs: LabLeg[]): BilanLine {
  const won = legs.filter((l) => l.result === "WON").length;
  const priced = legs.filter((l) => !l.unpriced);
  const roi = priced.length ? priced.reduce((a, l) => a + (l.result === "WON" ? l.odds - 1 : -1), 0) / priced.length : null;
  return { n: legs.length, won, rate: legs.length ? won / legs.length : null, roi };
}

/** Début de la saison en cours : 1er juillet. */
export function seasonStartOf(now: Date) {
  const y = now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  return new Date(Date.UTC(y, 6, 1));
}

export function labBilan(legs: LabLeg[], now: Date) {
  const since = (days: number) => legs.filter((l) => l.createdAt.getTime() >= now.getTime() - days * 86400_000);
  const season = legs.filter((l) => l.createdAt >= seasonStartOf(now));
  return {
    d7: bilanLine(since(7)),
    d30: bilanLine(since(30)),
    season: bilanLine(season),
    byType: BET_TYPES.map((t) => ({ type: t, ...bilanLine(season.filter((l) => betType(l.market) === t)) })).filter((x) => x.n > 0),
  };
}
export type LabBilan = ReturnType<typeof labBilan>;
