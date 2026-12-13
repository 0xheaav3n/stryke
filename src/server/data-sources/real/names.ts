/**
 * Rapprochement des noms d'équipes entre deux sources (football-data.org ↔ The Odds API).
 * Aucune devinette : un match n'est apparié que si les deux équipes et l'horaire concordent.
 */

const STOP = new Set(["fc", "cf", "afc", "ac", "as", "sc", "ssc", "club", "de", "del", "la", "le", "the", "calcio", "cd", "ud", "sd", "rc", "rcd", "sv", "1", "and", "football", "futbol", "hotspur"]);
const ALIAS: Record<string, string> = {
  munchen: "munich",
  koln: "cologne",
  milano: "milan",
  internazionale: "inter",
  saint: "st",
  wolverhampton: "wolves",
  wanderers: "wolves",
  utd: "united",
  man: "manchester",
  psg: "paris",
  germain: "germain",
  athletic: "athletic",
  atletico: "atletico",
};

export function tokens(name: string): string[] {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((t) => t && !STOP.has(t))
    .map((t) => ALIAS[t] ?? t);
}

const tokEq = (a: string, b: string) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)));

/** Similarité 0…1 : part des jetons du nom le plus court retrouvés dans l'autre. */
export function nameSimilarity(a: string, b: string): number {
  const ta = [...new Set(tokens(a))];
  const tb = [...new Set(tokens(b))];
  if (!ta.length || !tb.length) return 0;
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  const hit = short.filter((t) => long.some((u) => tokEq(t, u))).length;
  // pénalité légère quand le nom long a beaucoup de jetons non retrouvés
  return hit / short.length - Math.max(0, long.length - short.length) * 0.05;
}

export function bestSimilarity(name: string, variants: (string | null | undefined)[]) {
  return Math.max(0, ...variants.filter((v): v is string => !!v).map((v) => nameSimilarity(name, v)));
}

export interface Candidate {
  key: string;
  kickoff: Date;
  home: (string | null | undefined)[];
  away: (string | null | undefined)[];
}

/**
 * Trouve le match correspondant à un événement de cotes.
 * Conditions : coup d'envoi à moins de 3 h, chaque équipe ≥ 0,45 de similarité, meilleur candidat unique.
 */
export function matchEvent(ev: { home: string; away: string; kickoff: Date }, candidates: Candidate[]): string | null {
  const scored = candidates
    .filter((c) => Math.abs(c.kickoff.getTime() - ev.kickoff.getTime()) <= 3 * 3600_000)
    .map((c) => {
      const h = bestSimilarity(ev.home, c.home);
      const a = bestSimilarity(ev.away, c.away);
      return { key: c.key, h, a, s: h + a };
    })
    .filter((c) => c.h >= 0.45 && c.a >= 0.45)
    .sort((x, y) => y.s - x.s);
  if (!scored.length) return null;
  if (scored.length > 1 && scored[1].s >= scored[0].s - 0.05) return null; // ambigu : on n'apparie pas
  return scored[0].key;
}
