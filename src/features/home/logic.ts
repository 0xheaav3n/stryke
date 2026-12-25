/**
 * Accueil : règles pures (testées) — série de paris validés (« strike ») et choix du match phare du jour.
 */

export interface SettledLike {
  status: string;
  settledAt: Date | null;
  placedAt: Date;
}

/**
 * Série en cours : paris gagnés d'affilée, du plus récent au plus ancien, jusqu'au premier perdu.
 * Les paris remboursés ou annulés ne cassent pas la série et ne la prolongent pas. Record : plus longue série.
 */
export function strikes(bets: SettledLike[]) {
  const settled = bets
    .filter((b) => b.status === "WON" || b.status === "LOST")
    .sort((a, b) => (a.settledAt ?? a.placedAt).getTime() - (b.settledAt ?? b.placedAt).getTime());
  let run = 0;
  let record = 0;
  for (const b of settled) {
    run = b.status === "WON" ? run + 1 : 0;
    record = Math.max(record, run);
  }
  return { current: run, record };
}

/** Ordre d'affiche des compétitions (la plus suivie d'abord). */
export const COMPETITION_PRIORITY = ["CL", "EL", "PL", "PD", "SA", "BL1", "FL1", "ECL", "DED", "PPL", "ELC", "FL2", "BE1", "SPFL", "DSL", "SAU", "CDR", "CIT", "DFB", "CDF", "EFL", "FAC", "KNVB", "TCP"];

export interface FeaturedCandidate {
  id: string;
  status: string;
  kickoff: Date;
  competitionCode: string;
  /** places au classement des deux équipes (null si inconnues) */
  positions: [number | null, number | null];
}

/**
 * Match phare : d'abord les matchs encore à jouer ou en cours, puis la compétition la plus suivie,
 * puis l'affiche la plus haute au classement (somme des places), puis le plus proche coup d'envoi.
 */
export function pickFeatured<T extends FeaturedCandidate>(matches: T[]): T | null {
  if (!matches.length) return null;
  const open = (m: T) => (m.status === "LIVE" ? 0 : m.status === "SCHEDULED" ? 1 : 2);
  const prio = (m: T) => {
    const i = COMPETITION_PRIORITY.indexOf(m.competitionCode);
    return i < 0 ? COMPETITION_PRIORITY.length : i;
  };
  const rank = (m: T) => (m.positions[0] ?? 15) + (m.positions[1] ?? 15);
  return [...matches].sort((a, b) => open(a) - open(b) || prio(a) - prio(b) || rank(a) - rank(b) || a.kickoff.getTime() - b.kickoff.getTime())[0]!;
}
