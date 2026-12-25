/**
 * Règlements au-delà du score final (partie pure, testée) : buteur à partir de la feuille de match, et lecture
 * des deux équipes d'un libellé de match (« Lens – Lille »).
 */

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Le joueur de la feuille de match qui correspond au nom du pari : nom complet, ou même nom de famille et initiale compatible. */
export function findLine<T extends { name: string }>(selection: string, lines: T[]): T | null {
  const want = norm(selection);
  const exact = lines.filter((l) => norm(l.name) === want);
  if (exact.length === 1) return exact[0]!;
  const parts = want.split(" ");
  const last = parts[parts.length - 1]!;
  const first = parts.length > 1 ? parts[0]! : null;
  const byLast = lines.filter((l) => {
    const p = norm(l.name).split(" ");
    if (p[p.length - 1] !== last) return false;
    return !first || p.length === 1 || p[0]![0] === first[0];
  });
  return byLast.length === 1 ? byLast[0]! : null;
}

/** Buteur : gagné si le joueur a marqué (contre son camp exclu), perdu sinon ; joueur introuvable : réglage manuel. */
export function scorerResult(selection: string, lines: { name: string; goals: number }[]): "WON" | "LOST" | null {
  const l = findLine(selection, lines);
  return l ? (l.goals > 0 ? "WON" : "LOST") : null;
}

/** « Lens – Lille », « Lens - Lille », « Lens vs Lille » → ["Lens", "Lille"]. */
export function splitLabel(label: string): [string, string] | null {
  const p = label.split(/\s+(?:–|—|-|vs\.?|v)\s+/i);
  return p.length === 2 && p[0]!.trim() && p[1]!.trim() ? [p[0]!.trim(), p[1]!.trim()] : null;
}

export interface WaitingLeg {
  status: string;
  matchId: string | null;
  competition: string;
  match: { kickoff: Date; status: string } | null;
}

/**
 * Pourquoi un pari en cours ne se règle pas tout seul : rien tant que le match n'est pas fini ; sinon la raison
 * (match non relié, résultat pas encore reçu, marché que le score seul ne règle pas). La plus bloquante d'abord.
 */
export function waitReason(legs: WaitingLeg[], now: Date): string | null {
  const pending = legs.filter((l) => l.status === "PENDING");
  if (pending.some((l) => !l.matchId))
    return pending.some((l) => !l.matchId && l.competition === "Compétition non suivie")
      ? "Compétition non suivie : à régler à la main"
      : "Match non reconnu : à régler à la main";
  if (pending.some((l) => l.match?.status === "FINISHED")) return "Match terminé, marché à régler à la main";
  if (pending.some((l) => l.match && l.match.status !== "FINISHED" && now.getTime() - l.match.kickoff.getTime() > 3 * 3600_000)) return "En attente du résultat final";
  return null;
}
