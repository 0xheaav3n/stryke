export const BET_STATUSES = ["PENDING", "WON", "LOST", "VOID", "CANCELLED"] as const;
export type BetStatus = (typeof BET_STATUSES)[number];

export const BET_STATUS_LABEL: Record<BetStatus, string> = {
  PENDING: "En attente",
  WON: "Gagné",
  LOST: "Perdu",
  VOID: "Remboursé",
  CANCELLED: "Annulé",
};

export const MARKETS = [
  "1X2",
  "Double chance",
  "Plus/Moins 2,5",
  "Les deux équipes marquent",
  "Handicap asiatique",
  "Score exact",
  "Autre",
] as const;

/** Marché accepté : l'un de la liste, ou une ligne Plus/Moins en ,5 venue d'une source de cotes réelle. */
export function isKnownMarket(m: string) {
  return (MARKETS as readonly string[]).includes(m) || /^Plus\/Moins \d{1,2},5$/.test(m);
}
