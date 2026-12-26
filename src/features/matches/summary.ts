/**
 * Résumé d'un match (partie pure, testée) : tout en « X sur 10 » à partir des 10 derniers matchs des deux équipes.
 * Tendance n°1 du match, résultats, seuils de buts, tirs, séries marquantes et joueurs les plus réguliers.
 * Rien n'est inventé : une mesure absente des matchs (stats non publiées) est simplement laissée de côté.
 */
import type { PlayerGame, TeamGame } from "./insights";

export interface Rate {
  hits: number;
  n: number;
}

const rate = (games: TeamGame[], f: (g: TeamGame) => boolean | null): Rate => {
  const known = games.map(f).filter((v): v is boolean => v !== null);
  return { hits: known.filter(Boolean).length, n: known.length };
};
const share = (r: Rate) => (r.n ? r.hits / r.n : 0);

/** Résultats : victoires, nuls, défaites. */
export function record(games: TeamGame[]) {
  return {
    won: games.filter((g) => g.gf > g.ga).length,
    drawn: games.filter((g) => g.gf === g.ga).length,
    lost: games.filter((g) => g.gf < g.ga).length,
    n: games.length,
  };
}

/** 5 derniers résultats (du plus ancien au plus récent) et points pris. */
export function lastFive(games: TeamGame[]) {
  const form = games.slice(-5).map((g) => (g.gf > g.ga ? "V" : g.gf < g.ga ? "D" : "N")).join("");
  const points = [...form].reduce((a, r) => a + (r === "V" ? 3 : r === "N" ? 1 : 0), 0);
  return { form, points };
}

export const GOAL_LINES = [
  { key: "o15", label: "Plus de 1,5 but", test: (g: TeamGame) => g.gf + g.ga > 1 },
  { key: "o25", label: "Plus de 2,5 buts", test: (g: TeamGame) => g.gf + g.ga > 2 },
  { key: "o35", label: "Plus de 3,5 buts", test: (g: TeamGame) => g.gf + g.ga > 3 },
  { key: "btts", label: "Les deux marquent", test: (g: TeamGame) => g.gf > 0 && g.ga > 0 },
] as const;

export function goalLines(home: TeamGame[], away: TeamGame[]) {
  return GOAL_LINES.map((l) => ({ key: l.key, label: l.label, home: rate(home, l.test), away: rate(away, l.test) }));
}

/** Totaux sur les matchs où la statistique existe. */
export function shotTotals(games: TeamGame[]) {
  const sum = (key: string) => {
    const known = games.filter((g) => g.stats[key]);
    return known.length ? { total: known.reduce((a, g) => a + g.stats[key]![0], 0), n: known.length } : null;
  };
  return { goalsPerGame: games.length ? games.reduce((a, g) => a + g.gf, 0) / games.length : null, shots: sum("shots"), onTarget: sum("shots_on_target") };
}

export interface Trend {
  key: string;
  /** titre court (« Plus de 2,5 buts ») */
  title: string;
  home: Rate;
  away: Rate;
  /** phrase par équipe : « 3 buts ou plus » */
  phrase: string;
}

/** Tendances du match (les deux équipes ensemble), de la plus forte à la plus faible. Au moins 5 matchs de chaque côté. */
export function matchTrends(home: TeamGame[], away: TeamGame[]): Trend[] {
  const cards = (g: TeamGame) => (g.stats.yellow_cards ? g.stats.yellow_cards[0] + g.stats.yellow_cards[1] >= 4 : null);
  const corners = (g: TeamGame) => (g.stats.corners ? g.stats.corners[0] + g.stats.corners[1] >= 9 : null);
  const list: (Omit<Trend, "home" | "away"> & { f: (g: TeamGame) => boolean | null })[] = [
    { key: "o25", title: "Plus de 2,5 buts", phrase: "3 buts ou plus", f: (g) => g.gf + g.ga > 2 },
    { key: "u25", title: "Moins de 2,5 buts", phrase: "2 buts ou moins", f: (g) => g.gf + g.ga <= 2 },
    { key: "btts", title: "Les deux marquent", phrase: "les deux équipes ont marqué", f: (g) => g.gf > 0 && g.ga > 0 },
    { key: "nobtts", title: "Une équipe muette", phrase: "au moins une équipe n'a pas marqué", f: (g) => g.gf === 0 || g.ga === 0 },
    { key: "o35", title: "Plus de 3,5 buts", phrase: "4 buts ou plus", f: (g) => g.gf + g.ga > 3 },
    { key: "corners", title: "9 corners ou plus", phrase: "9 corners ou plus", f: corners },
    { key: "cards", title: "4 cartons ou plus", phrase: "4 cartons jaunes ou plus", f: cards },
  ];
  return list
    .map(({ f, ...t }) => ({ ...t, home: rate(home, f), away: rate(away, f) }))
    .filter((t) => t.home.n >= 5 && t.away.n >= 5)
    .sort((a, b) => share({ hits: b.home.hits + b.away.hits, n: b.home.n + b.away.n }) - share({ hits: a.home.hits + a.away.hits, n: a.home.n + a.away.n }));
}

export interface TeamTrend {
  side: "home" | "away";
  title: string;
  text: string;
  rate: Rate;
}

/** Séries marquantes d'une équipe (au moins 7 sur 10 de réussite), les plus fortes d'abord. */
export function teamTrends(games: TeamGame[], name: string, side: "home" | "away"): TeamTrend[] {
  const list: { title: string; text: string; f: (g: TeamGame) => boolean | null }[] = [
    { title: `${name} marque`, text: `A marqué dans`, f: (g) => g.gf > 0 },
    { title: `${name} marque 2 buts ou plus`, text: `2 buts ou plus marqués dans`, f: (g) => g.gf >= 2 },
    { title: `${name} encaisse`, text: `A encaissé au moins un but dans`, f: (g) => g.ga > 0 },
    { title: `${name} encaisse 2 buts ou plus`, text: `Au moins 2 buts encaissés dans`, f: (g) => g.ga >= 2 },
    { title: `${name} sans encaisser`, text: `N'a pas encaissé de but dans`, f: (g) => g.ga === 0 },
    { title: `${name} ne perd pas`, text: `Pas de défaite dans`, f: (g) => g.gf >= g.ga },
    { title: `${name} : 5 corners ou plus`, text: `5 corners ou plus obtenus dans`, f: (g) => (g.stats.corners ? g.stats.corners[0] >= 5 : null) },
    { title: `${name} : 4 tirs cadrés ou plus`, text: `4 tirs cadrés ou plus dans`, f: (g) => (g.stats.shots_on_target ? g.stats.shots_on_target[0] >= 4 : null) },
  ];
  return list
    .map((t) => ({ side, title: t.title, rate: rate(games, t.f), text: t.text }))
    .filter((t) => t.rate.n >= 5 && share(t.rate) >= 0.7)
    .map((t) => ({ ...t, text: `${t.text} ${t.rate.hits} de ses ${t.rate.n} derniers matchs.` }))
    .sort((a, b) => share(b.rate) - share(a.rate) || b.rate.n - a.rate.n);
}

export interface PlayerTrend {
  name: string;
  side: "home" | "away";
  prop: string;
  rate: Rate;
  /** réussites d'affilée en partant du dernier match joué */
  streak: number;
}

const PLAYER_PROPS: { prop: string; f: (l: NonNullable<PlayerGame["line"]>) => boolean; min: number }[] = [
  { prop: "Buteur", f: (l) => l.goals >= 1, min: 0.5 },
  { prop: "But ou passe décisive", f: (l) => l.goals + l.assists >= 1, min: 0.6 },
  { prop: "1+ tir cadré", f: (l) => l.shotsOnTarget >= 1, min: 0.7 },
  { prop: "2+ tirs", f: (l) => l.shots >= 2, min: 0.7 },
  { prop: "1+ faute subie", f: (l) => l.foulsSuffered >= 1, min: 0.8 },
  { prop: "2+ fautes subies", f: (l) => l.foulsSuffered >= 2, min: 0.7 },
];

/**
 * Paris joueurs les plus réguliers : pour chaque joueur (au moins 4 matchs joués), la mesure la plus « rare » qu'il
 * réussit souvent (Buteur avant 1+ tir cadré, etc.), avec sa série en cours. Les 5 meilleurs des deux équipes.
 */
export function playerTrends(players: { name: string; side: "home" | "away"; games: PlayerGame[] }[], limit = 5): PlayerTrend[] {
  const out: PlayerTrend[] = [];
  for (const p of players) {
    const lines = p.games.map((g) => g.line).filter((l): l is NonNullable<PlayerGame["line"]> => !!l);
    if (lines.length < 4) continue;
    for (const pr of PLAYER_PROPS) {
      const hits = lines.filter(pr.f).length;
      if (hits / lines.length < pr.min) continue;
      let streak = 0;
      for (const l of [...lines].reverse()) {
        if (!pr.f(l)) break;
        streak++;
      }
      out.push({ name: p.name, side: p.side, prop: pr.prop, rate: { hits, n: lines.length }, streak });
      break;
    }
  }
  const weight = (t: PlayerTrend) => share(t.rate) + (t.prop === "Buteur" ? 0.3 : t.prop === "But ou passe décisive" ? 0.2 : 0) + t.rate.n / 100;
  return out.sort((a, b) => weight(b) - weight(a)).slice(0, limit);
}

/** Couleur lisible en texte sur fond noir : une couleur trop sombre est éclaircie. */
export function readable(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1]!, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const dark = lum >= 0.12 ? hex : `color-mix(in oklab, ${hex} ${lum < 0.04 ? 45 : 65}%, white)`;
  // thème clair : les couleurs claires (jaune, ciel) sont foncées pour rester lisibles sur fond blanc
  const light = lum <= 0.25 ? hex : `color-mix(in oklab, ${hex} ${lum > 0.6 ? 45 : 62}%, black)`;
  return light === dark ? hex : `light-dark(${light}, ${dark})`;
}
