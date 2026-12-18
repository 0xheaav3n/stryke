/**
 * Doublons probables dans l'historique : même mise, même cote, mêmes sélections (pari, choix, cote), placés à moins de
 * 24 h l'un de l'autre. Arrive quand un ticket est importé deux fois avec une heure différente, ou saisi depuis
 * « Mes paris » puis importé. L'heure exacte n'entre pas en compte : elle diffère justement d'une saisie à l'autre.
 */

export interface DupLike {
  id: string;
  stake: number;
  odds: number;
  market: string;
  selection: string;
  placedAt: Date;
  isDemo?: boolean;
  status?: string;
  legs?: { market: string; selection: string; odds: number }[] | null;
}

const WINDOW_MS = 24 * 3600_000;
const clean = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9,.+]+/g, " ")
    .trim();

/** Empreinte d'un pari, indépendante de l'heure et de l'ordre des sélections. */
export function betSignature(b: Omit<DupLike, "id" | "placedAt">): string {
  const legs = b.legs?.length ? b.legs : [{ market: b.market, selection: b.selection, odds: b.odds }];
  const parts = legs.map((l) => `${clean(l.market)}|${clean(l.selection)}|${l.odds.toFixed(2)}`).sort();
  return `${b.stake.toFixed(2)}@${b.odds.toFixed(2)}#${parts.join("&")}`;
}

/** Vrai si `b` ressemble à un pari déjà présent dans `existing`. */
export function isDuplicateOf(b: Omit<DupLike, "id">, existing: Omit<DupLike, "id">[]): boolean {
  const sig = betSignature(b);
  return existing.some((e) => !e.isDemo && e.status !== "CANCELLED" && Math.abs(e.placedAt.getTime() - b.placedAt.getTime()) < WINDOW_MS && betSignature(e) === sig);
}

/** Paris de l'historique qui doublonnent un pari placé avant eux (le premier est gardé comme original). */
export function duplicateIds(bets: DupLike[]): Set<string> {
  const out = new Set<string>();
  const sorted = [...bets].filter((b) => !b.isDemo && b.status !== "CANCELLED").sort((a, b) => a.placedAt.getTime() - b.placedAt.getTime() || a.id.localeCompare(b.id));
  sorted.forEach((b, i) => {
    if (isDuplicateOf(b, sorted.slice(0, i))) out.add(b.id);
  });
  return out;
}
