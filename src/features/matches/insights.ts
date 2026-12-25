/**
 * Calculs de la fiche match (partie pure, testée) : scénario (1N2 et scores probables), séries des 10 derniers matchs
 * (équipes et joueurs), face-à-face et profil (radar) d'un joueur comparé à la moyenne de son poste.
 * Toutes les valeurs viennent des matchs terminés en base : rien n'est inventé quand une donnée manque.
 */

/* ------------------------------------------------------------------ scénario */

export interface ScoreProb {
  home: number;
  away: number;
  p: number;
}

/** Les `n` scores les plus probables d'une matrice (lignes : buts à domicile, colonnes : à l'extérieur). */
export function topScores(matrix: number[][], n = 3): ScoreProb[] {
  const all: ScoreProb[] = [];
  matrix.forEach((row, i) => row.forEach((p, j) => all.push({ home: i, away: j, p })));
  return all.sort((a, b) => b.p - a.p || a.home + a.away - (b.home + b.away)).slice(0, n);
}

/** 1N2 d'une matrice de scores. */
export function outcomeOf(matrix: number[][]) {
  let h = 0, d = 0, a = 0;
  matrix.forEach((row, i) => row.forEach((p, j) => (i > j ? (h += p) : i === j ? (d += p) : (a += p))));
  const t = h + d + a || 1;
  return { home: h / t, draw: d / t, away: a / t };
}

/** Part des scores qui remplissent une condition (plus de 2,5 buts, les deux marquent…). */
export function matrixShare(matrix: number[][], f: (h: number, a: number) => boolean) {
  let p = 0;
  matrix.forEach((row, i) => row.forEach((v, j) => (f(i, j) ? (p += v) : 0)));
  return p;
}

/* ------------------------------------------------------------------ séries */

export interface TeamGame {
  matchId: string;
  kickoff: Date;
  home: boolean;
  opponent: { name: string; shortName: string; crestUrl: string | null };
  gf: number;
  ga: number;
  /** statistiques du match (clé MatchStat → [pour, contre]) */
  stats: Record<string, [number, number]>;
}

export interface Metric<T> {
  key: string;
  label: string;
  /** seuil proposé : valeur atteinte ou dépassée (« 1+ ») */
  threshold: number;
  value: (g: T) => number | null;
}

const stat = (key: string, side: 0 | 1) => (g: TeamGame) => g.stats[key]?.[side] ?? null;
const both = (key: string) => (g: TeamGame) => (g.stats[key] ? g.stats[key]![0] + g.stats[key]![1] : null);

export const TEAM_METRICS: Metric<TeamGame>[] = [
  { key: "gf", label: "Buts marqués", threshold: 1, value: (g) => g.gf },
  { key: "ga", label: "Buts encaissés", threshold: 1, value: (g) => g.ga },
  { key: "total", label: "Buts du match", threshold: 3, value: (g) => g.gf + g.ga },
  { key: "btts", label: "Les deux marquent", threshold: 1, value: (g) => (g.gf > 0 && g.ga > 0 ? 1 : 0) },
  { key: "corners", label: "Corners", threshold: 5, value: stat("corners", 0) },
  { key: "corners_all", label: "Corners du match", threshold: 9, value: both("corners") },
  { key: "sot", label: "Tirs cadrés", threshold: 4, value: stat("shots_on_target", 0) },
  { key: "cards", label: "Cartons du match", threshold: 4, value: (g) => (g.stats.yellow_cards ? g.stats.yellow_cards[0] + g.stats.yellow_cards[1] + (g.stats.red_cards ? g.stats.red_cards[0] + g.stats.red_cards[1] : 0) : null) },
];

export interface PlayerGame {
  matchId: string;
  kickoff: Date;
  opponent: { name: string; shortName: string; crestUrl: string | null };
  /** null : n'a pas joué ce match de son équipe */
  line: { goals: number; assists: number; shots: number; shotsOnTarget: number; foulsSuffered: number; yellow: number; red: number } | null;
}

export const PLAYER_METRICS: Metric<PlayerGame>[] = [
  { key: "goals", label: "Buts", threshold: 1, value: (g) => g.line?.goals ?? null },
  { key: "ga", label: "Buts + passes déc.", threshold: 1, value: (g) => (g.line ? g.line.goals + g.line.assists : null) },
  { key: "shots", label: "Tirs", threshold: 2, value: (g) => g.line?.shots ?? null },
  { key: "sot", label: "Tirs cadrés", threshold: 1, value: (g) => g.line?.shotsOnTarget ?? null },
  { key: "fouls", label: "Fautes subies", threshold: 2, value: (g) => g.line?.foulsSuffered ?? null },
];

export interface SeriesSummary {
  values: (number | null)[];
  /** matchs où la donnée existe */
  n: number;
  hits: number;
  average: number | null;
}

/** Série d'une mesure sur des matchs (du plus ancien au plus récent) et taux de réussite d'un seuil. */
export function series<T>(games: T[], metric: Metric<T>, threshold = metric.threshold): SeriesSummary {
  const values = games.map((g) => metric.value(g));
  const known = values.filter((v): v is number => v !== null);
  return {
    values,
    n: known.length,
    hits: known.filter((v) => v >= threshold).length,
    average: known.length ? known.reduce((a, v) => a + v, 0) / known.length : null,
  };
}

/* ------------------------------------------------------------------ face-à-face */

export interface TeamProfile {
  games: number;
  goalsFor: number;
  goalsAgainst: number;
  shots: number | null;
  shotsOnTarget: number | null;
  corners: number | null;
  possession: number | null;
  cards: number | null;
  /** parts de matchs (0 à 1) */
  btts: number;
  over25: number;
  cleanSheets: number;
}

const avg = (xs: (number | null)[]) => {
  const k = xs.filter((x): x is number => x !== null);
  return k.length ? k.reduce((a, x) => a + x, 0) / k.length : null;
};

export function teamProfile(games: TeamGame[]): TeamProfile | null {
  if (!games.length) return null;
  const n = games.length;
  return {
    games: n,
    goalsFor: games.reduce((a, g) => a + g.gf, 0) / n,
    goalsAgainst: games.reduce((a, g) => a + g.ga, 0) / n,
    shots: avg(games.map(stat("shots", 0))),
    shotsOnTarget: avg(games.map(stat("shots_on_target", 0))),
    corners: avg(games.map(stat("corners", 0))),
    possession: avg(games.map(stat("possession", 0))),
    cards: avg(games.map((g) => (g.stats.yellow_cards ? g.stats.yellow_cards[0] + (g.stats.red_cards?.[0] ?? 0) : null))),
    btts: games.filter((g) => g.gf > 0 && g.ga > 0).length / n,
    over25: games.filter((g) => g.gf + g.ga > 2).length / n,
    cleanSheets: games.filter((g) => g.ga === 0).length / n,
  };
}

export interface PlayerLine {
  playerRef: string;
  name: string;
  position: string | null;
  goals: number;
  assists: number;
  shots: number;
  shotsOnTarget: number;
  foulsSuffered: number;
  yellow: number;
  red: number;
}

export interface PlayerProfile {
  playerRef: string;
  name: string;
  /** poste le plus fréquent */
  position: string | null;
  games: number;
  goals: number;
  assists: number;
  /** par match */
  perGame: { goals: number; assists: number; shots: number; shotsOnTarget: number; foulsSuffered: number };
  cards: number;
}

/** Totaux et moyennes par match d'un joueur, à partir de ses lignes de match. */
export function playerProfile(lines: PlayerLine[]): PlayerProfile | null {
  if (!lines.length) return null;
  const n = lines.length;
  const sum = (k: keyof Pick<PlayerLine, "goals" | "assists" | "shots" | "shotsOnTarget" | "foulsSuffered" | "yellow" | "red">) => lines.reduce((a, l) => a + l[k], 0);
  const posCount = new Map<string, number>();
  for (const l of lines) if (l.position) posCount.set(l.position, (posCount.get(l.position) ?? 0) + 1);
  const position = [...posCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return {
    playerRef: lines[0]!.playerRef,
    name: lines[lines.length - 1]!.name,
    position,
    games: n,
    goals: sum("goals"),
    assists: sum("assists"),
    perGame: { goals: sum("goals") / n, assists: sum("assists") / n, shots: sum("shots") / n, shotsOnTarget: sum("shotsOnTarget") / n, foulsSuffered: sum("foulsSuffered") / n },
    cards: sum("yellow") + sum("red"),
  };
}

/** Joueurs d'une équipe classés par menace offensive (buts + passes, puis tirs), avec un minimum de matchs. */
export function keyPlayers(lines: PlayerLine[], minGames = 2, limit = 8): PlayerProfile[] {
  const by = new Map<string, PlayerLine[]>();
  for (const l of lines) by.set(l.playerRef, [...(by.get(l.playerRef) ?? []), l]);
  return [...by.values()]
    .map(playerProfile)
    .filter((p): p is PlayerProfile => !!p && p.games >= minGames && p.position !== "GK")
    .sort((a, b) => b.goals + b.assists - (a.goals + a.assists) || b.perGame.shots - a.perGame.shots)
    .slice(0, limit);
}

export const RADAR_AXES = [
  { key: "goals", label: "Buts" },
  { key: "assists", label: "Passes D." },
  { key: "shots", label: "Tirs" },
  { key: "shotsOnTarget", label: "Tirs cadrés" },
  { key: "foulsSuffered", label: "Fautes subies" },
] as const;
export type RadarKey = (typeof RADAR_AXES)[number]["key"];

/** Moyenne par match d'un poste dans le championnat (joueurs ayant au moins `minGames` matchs). */
export function positionAverage(profiles: PlayerProfile[], position: string | null, minGames = 3): Record<RadarKey, number> | null {
  const pool = profiles.filter((p) => p.games >= minGames && (!position || p.position === position));
  if (pool.length < 5) return null;
  const out = {} as Record<RadarKey, number>;
  for (const a of RADAR_AXES) out[a.key] = pool.reduce((s, p) => s + p.perGame[a.key], 0) / pool.length;
  return out;
}

/**
 * Point du radar sur chaque axe (0 à 1) : la moyenne du poste est à mi-rayon, le double de la moyenne au bord.
 * Un axe sans moyenne utile (0) reste au centre.
 */
export function radarPoints(perGame: Record<RadarKey, number>, average: Record<RadarKey, number>) {
  return RADAR_AXES.map((a) => ({ ...a, value: perGame[a.key], average: average[a.key], r: average[a.key] > 0 ? Math.min(1, perGame[a.key] / (2 * average[a.key])) : 0 }));
}
