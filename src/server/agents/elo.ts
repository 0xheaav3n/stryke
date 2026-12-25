import { nameSimilarity } from "@/server/data-sources/real/names";
import { DC_RHO, tau, type LeagueBase, type ScoreModel } from "./quant-engine";

/*
 * Classement Elo des clubs (ClubElo, api.clubelo.com, gratuit) : un indice de force recalculé après chaque journée
 * pour les championnats européens. Fonctions pures, testées ; la lecture réseau est dans elo-source.ts.
 */

export interface EloRow {
  club: string;
  /** code pays ClubElo (ENG, FRA, ITA…) */
  country: string;
  level: number;
  elo: number;
  rank: number | null;
}

/** Lecture du CSV ClubElo : « Rank,Club,Country,Level,Elo,From,To ». */
export function parseClubElo(csv: string): EloRow[] {
  const lines = csv.trim().split(/\r?\n/);
  const head = lines.shift()?.split(",").map((h) => h.trim().toLowerCase()) ?? [];
  const col = (n: string) => head.indexOf(n);
  const [r, c, k, l, e] = ["rank", "club", "country", "level", "elo"].map(col);
  if (c! < 0 || e! < 0) return [];
  return lines.flatMap((line) => {
    const f = line.split(",");
    const elo = Number(f[e!]);
    if (!f[c!] || !Number.isFinite(elo)) return [];
    const rank = Number(f[r!]);
    return [{ club: f[c!]!.trim(), country: (f[k!] ?? "").trim(), level: Number(f[l!]) || 1, elo, rank: Number.isFinite(rank) && rank > 0 ? rank : null }];
  });
}

/** Pays ClubElo d'une compétition (nom du pays de la compétition, en anglais ou en français). */
const COUNTRY: Record<string, string> = {
  england: "ENG", angleterre: "ENG", france: "FRA", italy: "ITA", italie: "ITA", spain: "ESP", espagne: "ESP",
  germany: "GER", allemagne: "GER", portugal: "POR", netherlands: "NED", "pays-bas": "NED", belgium: "BEL", belgique: "BEL",
  scotland: "SCO", ecosse: "SCO", turkey: "TUR", turquie: "TUR", greece: "GRE", grece: "GRE", austria: "AUT", autriche: "AUT",
  switzerland: "SUI", suisse: "SUI", denmark: "DEN", danemark: "DEN",
};
export const eloCountry = (country: string | null | undefined) =>
  country ? (COUNTRY[country.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim()] ?? null) : null;

/** Noms ClubElo abrégés que le rapprochement par mots ne retrouve pas seul. */
const CLUBELO_NAMES: Record<string, string> = {
  "Paris SG": "Paris Saint Germain",
  "Man City": "Manchester City",
  "Man United": "Manchester United",
  Forest: "Nottingham Forest",
  Gladbach: "Monchengladbach",
  Bayern: "Bayern Munich",
  Sporting: "Sporting CP",
  "Red Star": "Crvena Zvezda",
  Atletico: "Atletico Madrid",
  "Sheffield United": "Sheffield United",
  "Saint-Etienne": "Saint Etienne",
  Rennes: "Stade Rennais",
  Bilbao: "Athletic Club Bilbao",
  Sociedad: "Real Sociedad",
  Espanyol: "Espanyol de Barcelona",
  Leverkusen: "Bayer 04 Leverkusen",
  Koeln: "FC Koln",
  Benfica: "Sport Lisboa e Benfica",
  Braga: "Sporting Clube de Braga",
  Guimaraes: "Vitoria Guimaraes",
  Frankfurt: "Eintracht Frankfurt",
  Werder: "Werder Bremen",
};

/**
 * Ligne Elo d'une équipe : meilleur nom approchant (≥ 0,75) parmi les clubs de son pays (tous pays pour une coupe
 * d'Europe), sans ambiguïté. Null plutôt qu'une devinette.
 */
export function findElo(names: (string | null | undefined)[], rows: EloRow[], country: string | null = null): EloRow | null {
  const pool = country ? rows.filter((r) => r.country === country) : rows;
  const scored = pool
    .map((r) => {
      const variants = [r.club, CLUBELO_NAMES[r.club]].filter((v): v is string => !!v);
      const s = Math.max(...names.filter((n): n is string => !!n).flatMap((n) => variants.map((v) => nameSimilarity(n, v))));
      return { r, s };
    })
    .filter((x) => x.s >= 0.75)
    .sort((a, b) => b.s - a.s);
  if (!scored.length) return null;
  if (scored.length > 1 && scored[1]!.s > scored[0]!.s - 0.03 && scored[1]!.r.elo !== scored[0]!.r.elo) return null;
  return scored[0]!.r;
}

/** Avantage du terrain en points Elo (valeur classique ; réglée par le backtest). */
export const ELO_HOME = 65;

/** Résultat attendu de l'équipe qui reçoit (victoire = 1, nul = ½) selon l'écart Elo. */
export const eloExpected = (home: number, away: number, hfa = ELO_HOME) => 1 / (1 + Math.pow(10, -(home - away + hfa) / 400));

function pmf(l: number, n: number) {
  const out = [Math.exp(-l)];
  for (let k = 1; k <= n; k++) out.push((out[k - 1]! * l) / k);
  return out;
}

function eloGrid(lh: number, la: number, n = 10) {
  const a = pmf(lh, n), b = pmf(la, n);
  const g = a.map((x, i) => b.map((y, j) => Math.max(0, x * y * tau(i, j, lh, la, DC_RHO))));
  const s = g.flat().reduce((u, v) => u + v, 0);
  return g.map((r) => r.map((v) => v / s));
}

/**
 * Modèle de scores tiré de l'Elo : le nombre total de buts est celui de la ligue, et sa répartition entre les deux
 * équipes est choisie pour retrouver le résultat attendu par l'Elo (victoire + ½ nul). Couvre ainsi tous les marchés.
 */
export function eloModel(home: number, away: number, base: Pick<LeagueBase, "home" | "away">, hfa = ELO_HOME): ScoreModel {
  const target = eloExpected(home, away, hfa);
  const total = Math.max(1.5, base.home + base.away);
  const expected = (s: number) => {
    const g = eloGrid(total * s, total * (1 - s));
    let e = 0;
    g.forEach((r, i) => r.forEach((v, j) => (e += i > j ? v : i === j ? v / 2 : 0)));
    return e;
  };
  let lo = 0.03, hi = 0.97;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (expected(mid) < target) lo = mid;
    else hi = mid;
  }
  const s = (lo + hi) / 2;
  return { lambdaHome: total * s, lambdaAway: total * (1 - s), matrix: eloGrid(total * s, total * (1 - s)), sampleHome: 0, sampleAway: 0 };
}

/** Mélange de deux modèles de scores : `w` pour le second (0 = premier seul). */
export function blendModels(a: ScoreModel, b: ScoreModel, w: number): ScoreModel {
  const n = Math.min(a.matrix.length, b.matrix.length);
  const matrix = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (1 - w) * a.matrix[i]![j]! + w * b.matrix[i]![j]!));
  return {
    lambdaHome: (1 - w) * a.lambdaHome + w * b.lambdaHome,
    lambdaAway: (1 - w) * a.lambdaAway + w * b.lambdaAway,
    matrix,
    sampleHome: a.sampleHome,
    sampleAway: a.sampleAway,
  };
}

/** Ligne Elo du dossier : les deux indices et le résultat attendu de l'équipe qui reçoit, ou null si une équipe manque. */
export function eloText(
  match: { homeTeam: { name: string; shortName: string; aliases?: string | null; country?: string | null }; awayTeam: { name: string; shortName: string; aliases?: string | null; country?: string | null }; competition: { country?: string | null } },
  rows: EloRow[],
): string | null {
  if (!rows.length) return null;
  const names = (t: { name: string; shortName: string; aliases?: string | null }) => [t.name, t.shortName, ...(t.aliases?.split("|") ?? [])];
  const country = (t: { country?: string | null }) => eloCountry(match.competition.country) ?? eloCountry(t.country);
  const h = findElo(names(match.homeTeam), rows, country(match.homeTeam));
  const a = findElo(names(match.awayTeam), rows, country(match.awayTeam));
  if (!h || !a) return null;
  const rank = (r: EloRow) => (r.rank ? ` (${r.rank}e club européen)` : "");
  const e = Math.round(eloExpected(h.elo, a.elo) * 100);
  return `Indice Elo (ClubElo) : ${match.homeTeam.name} ${Math.round(h.elo)}${rank(h)}, ${match.awayTeam.name} ${Math.round(a.elo)}${rank(a)} ; avec l'avantage du terrain, ${match.homeTeam.name} attendu à ${e} % (victoire plus moitié des nuls)`;
}
