/**
 * Classements et fiche club (partie pure, testée).
 * Ordre des compétitions : championnats suivis d'abord (France, puis grands championnats), coupes d'Europe ensuite.
 */

const ORDER = ["FL1", "PL", "PD", "SA", "BL1", "FL2", "ELC", "PPL", "DED", "BE1", "SPFL", "DSL", "SAU", "CL", "EL", "ECL"];
export const EUROPE = new Set(["CL", "EL", "ECL"]);

/** Code interne d'une compétition (« real:fd-c-FL1 » → « FL1 »). */
export const compCode = (id: string) => id.split("fd-c-")[1] ?? id;

export function sortCompetitions<T extends { id: string; name: string }>(list: T[]): T[] {
  const rank = (c: T) => {
    const i = ORDER.indexOf(compCode(c.id));
    return i < 0 ? (EUROPE.has(compCode(c.id)) ? 200 : 100) : i;
  };
  return [...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "fr"));
}

/** « 1er », « 2e »… */
export const ordinal = (n: number) => `${n}${n === 1 ? "er" : "e"}`;

export interface Played {
  /** l'équipe jouait à domicile */
  home: boolean;
  gf: number;
  ga: number;
}

export const resultOf = (g: Played) => (g.gf > g.ga ? "V" : g.gf < g.ga ? "D" : "N");

/** Bilan d'une liste de matchs : victoires, nuls, défaites, buts, et parts utiles aux paris. */
export function seasonRecord(games: Played[]) {
  const n = games.length;
  const by = (f: (g: Played) => boolean) => games.filter(f).length;
  const split = (home: boolean) => {
    const g = games.filter((x) => x.home === home);
    return { n: g.length, won: g.filter((x) => x.gf > x.ga).length, drawn: g.filter((x) => x.gf === x.ga).length, lost: g.filter((x) => x.gf < x.ga).length };
  };
  return {
    n,
    won: by((g) => g.gf > g.ga),
    drawn: by((g) => g.gf === g.ga),
    lost: by((g) => g.gf < g.ga),
    goalsFor: games.reduce((a, g) => a + g.gf, 0),
    goalsAgainst: games.reduce((a, g) => a + g.ga, 0),
    cleanSheets: by((g) => g.ga === 0),
    over25: by((g) => g.gf + g.ga > 2),
    btts: by((g) => g.gf > 0 && g.ga > 0),
    home: split(true),
    away: split(false),
  };
}

/** Forme : derniers résultats d'une équipe (du plus ancien au plus récent). */
export const formOf = (games: Played[], n = 5) => games.slice(-n).map(resultOf).join("");
