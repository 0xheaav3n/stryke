/**
 * Stats des joueurs (partie pure) : classements par statistique, bilan de saison et séries pour les paris joueurs.
 * Données : fiches ESPN des matchs terminés (une ligne par joueur ayant joué).
 */

export interface StatLine {
  starter: boolean;
  goals: number;
  assists: number;
  shots: number;
  shotsOnTarget: number;
  foulsCommitted: number;
  foulsSuffered: number;
  yellow: number;
  red: number;
}

export type StatKey = "goals" | "assists" | "ga" | "shotsOnTarget" | "shots" | "foulsSuffered" | "cards";

export const STATS: { key: StatKey; label: string; short: string; of: (l: StatLine) => number }[] = [
  { key: "goals", label: "Buts", short: "Buts", of: (l) => l.goals },
  { key: "assists", label: "Passes décisives", short: "Passes", of: (l) => l.assists },
  { key: "ga", label: "Buts + passes", short: "B+P", of: (l) => l.goals + l.assists },
  { key: "shotsOnTarget", label: "Tirs cadrés", short: "Cadrés", of: (l) => l.shotsOnTarget },
  { key: "shots", label: "Tirs", short: "Tirs", of: (l) => l.shots },
  { key: "foulsSuffered", label: "Fautes subies", short: "Fautes sub.", of: (l) => l.foulsSuffered },
  { key: "cards", label: "Cartons", short: "Cartons", of: (l) => l.yellow + l.red },
];
export const statOf = (key: string | undefined) => STATS.find((s) => s.key === key) ?? STATS[0]!;

export interface Totals extends StatLine {
  played: number;
  started: number;
}

export function totals(lines: StatLine[]): Totals {
  const t: Totals = { played: lines.length, started: 0, starter: false, goals: 0, assists: 0, shots: 0, shotsOnTarget: 0, foulsCommitted: 0, foulsSuffered: 0, yellow: 0, red: 0 };
  for (const l of lines) {
    if (l.starter) t.started++;
    t.goals += l.goals;
    t.assists += l.assists;
    t.shots += l.shots;
    t.shotsOnTarget += l.shotsOnTarget;
    t.foulsCommitted += l.foulsCommitted;
    t.foulsSuffered += l.foulsSuffered;
    t.yellow += l.yellow;
    t.red += l.red;
  }
  return t;
}

export interface RankRow {
  playerRef: string;
  value: number;
  played: number;
  perGame: number;
}

/** Classement d'une statistique : total, départagé par le moins de matchs joués ; minimum de matchs pour figurer. */
export function rank(players: { playerRef: string; lines: StatLine[] }[], key: StatKey, minPlayed = 1): RankRow[] {
  const stat = statOf(key);
  return players
    .filter((p) => p.lines.length >= minPlayed)
    .map((p) => {
      const value = p.lines.reduce((a, l) => a + stat.of(l), 0);
      return { playerRef: p.playerRef, value, played: p.lines.length, perGame: value / p.lines.length };
    })
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value || a.played - b.played || b.perGame - a.perGame);
}

/** Paris joueurs courants et leur condition sur un match. */
export const PROPS: { key: string; label: string; f: (l: StatLine) => boolean }[] = [
  { key: "goal", label: "Buteur", f: (l) => l.goals >= 1 },
  { key: "ga", label: "But ou passe décisive", f: (l) => l.goals + l.assists >= 1 },
  { key: "sot1", label: "1+ tir cadré", f: (l) => l.shotsOnTarget >= 1 },
  { key: "sot2", label: "2+ tirs cadrés", f: (l) => l.shotsOnTarget >= 2 },
  { key: "sh2", label: "2+ tirs", f: (l) => l.shots >= 2 },
  { key: "fs1", label: "1+ faute subie", f: (l) => l.foulsSuffered >= 1 },
  { key: "fs2", label: "2+ fautes subies", f: (l) => l.foulsSuffered >= 2 },
  { key: "card", label: "Carton", f: (l) => l.yellow + l.red >= 1 },
];

export interface PropRate {
  key: string;
  label: string;
  last5: { hits: number; n: number };
  last10: { hits: number; n: number };
  season: { hits: number; n: number };
  /** réussites d'affilée en partant du dernier match joué */
  streak: number;
}

/** Réussite de chaque pari joueur sur les 5 et 10 derniers matchs joués et la saison (lignes du plus ancien au plus récent). */
export function propRates(lines: StatLine[]): PropRate[] {
  const count = (ls: StatLine[], f: (l: StatLine) => boolean) => ({ hits: ls.filter(f).length, n: ls.length });
  return PROPS.map((p) => {
    let streak = 0;
    for (const l of [...lines].reverse()) {
      if (!p.f(l)) break;
      streak++;
    }
    return { key: p.key, label: p.label, last5: count(lines.slice(-5), p.f), last10: count(lines.slice(-10), p.f), season: count(lines, p.f), streak };
  });
}

/** Poste le plus fréquent hors banc. */
export function mainPosition(positions: (string | null)[]): string | null {
  const n = new Map<string, number>();
  for (const p of positions) if (p && p !== "SUB") n.set(p, (n.get(p) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

export const POSITION: Record<string, string> = { GK: "Gardien", DF: "Défenseur", MF: "Milieu", FW: "Attaquant" };

/** Classement à partir des totaux déjà additionnés par la base (même ordre que `rank`). */
export function rankTotals(players: { playerRef: string; totals: StatLine; played: number }[], key: StatKey): RankRow[] {
  const stat = statOf(key);
  return players
    .map((p) => {
      const value = stat.of(p.totals);
      return { playerRef: p.playerRef, value, played: p.played, perGame: p.played ? value / p.played : 0 };
    })
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value || a.played - b.played || b.perGame - a.perGame);
}
