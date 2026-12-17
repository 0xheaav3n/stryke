/**
 * Ossature d'analyse de Stryke : chaque match est étudié module par module (performance collective, tactique,
 * joueurs, forme, contexte des clubs, contexte du match, confrontations, coups de pied arrêtés, analyse temporelle,
 * scénarios, marchés, cotes). Chaque module dit ce qu'il sait, avec un niveau de fiabilité, et ce qu'il ne sait pas :
 * une donnée inconnue reste inconnue.
 *
 * Fonctions pures (aucun accès à la base), pour être testées.
 */

export type Reliability = "Confirmé" | "Fiable" | "Probable" | "Incertain" | "Non vérifié" | "Indisponible";

export interface ModuleBlock {
  id: string;
  name: string;
  status: Reliability;
  lines: string[];
}

export const MODULES = {
  TEAM: { id: "01", name: "Performance collective" },
  TACTICS: { id: "02", name: "Analyse tactique" },
  PLAYERS: { id: "03", name: "Joueurs" },
  FORM: { id: "04", name: "Forme et dynamique" },
  CLUB: { id: "05", name: "Contexte des clubs" },
  MATCH: { id: "06", name: "Contexte du match" },
  H2H: { id: "07", name: "Confrontations directes" },
  SET_PIECES: { id: "08", name: "Coups de pied arrêtés" },
  TIMELINE: { id: "09", name: "Analyse temporelle" },
  SCENARIOS: { id: "10", name: "Scénarios" },
  MARKETS: { id: "11", name: "Marchés" },
  ODDS: { id: "12", name: "Cotes et marché" },
} as const;

export const block = (m: { id: string; name: string }, status: Reliability, lines: string[]): ModuleBlock => ({ id: m.id, name: m.name, status, lines });

export interface Game {
  kickoff: Date;
  competitionId: string;
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number;
  awayScore: number;
  /** statistiques du match (clé → domicile / extérieur), si la source les fournit */
  stats: { key: string; home: number; away: number }[];
  /** buts minute par minute, si la source les fournit */
  goals: { minute: number; side: "HOME" | "AWAY" }[];
}

export const n2 = (x: number) => x.toFixed(2).replace(".", ",");
const n1 = (x: number) => x.toFixed(1).replace(".", ",");
const pct = (x: number) => `${Math.round(x * 100)} %`;
const mine = (g: Game, teamId: string) => (g.homeTeamId === teamId ? g.homeScore : g.awayScore);
const theirs = (g: Game, teamId: string) => (g.homeTeamId === teamId ? g.awayScore : g.homeScore);
const opponent = (g: Game, teamId: string) => (g.homeTeamId === teamId ? g.awayTeamId : g.homeTeamId);

export interface Record {
  n: number;
  w: number;
  d: number;
  l: number;
  gf: number;
  ga: number;
  ppm: number;
}

export function record(games: Game[], teamId: string): Record {
  const r = { n: games.length, w: 0, d: 0, l: 0, gf: 0, ga: 0, ppm: 0 };
  for (const g of games) {
    const a = mine(g, teamId), b = theirs(g, teamId);
    r.gf += a;
    r.ga += b;
    if (a > b) r.w++;
    else if (a === b) r.d++;
    else r.l++;
  }
  r.ppm = r.n ? (3 * r.w + r.d) / r.n : 0;
  return r;
}

export const recordText = (r: Record) => `${r.w}V ${r.d}N ${r.l}D, ${r.gf}-${r.ga}, ${n2(r.ppm)} pt/match`;

/**
 * Forme sur 5, 10 et 15 matchs (le plus récent d'abord), puis corrigée selon le niveau des adversaires : points par
 * match contre la moitié haute et la moitié basse du classement (championnat du match uniquement).
 */
export function formLines(name: string, games: Game[], teamId: string, rankOf: (teamId: string) => number | null, tableSize: number): string[] {
  if (!games.length) return [`${name} : aucun match terminé en base`];
  const out: string[] = [];
  for (const k of [5, 10, 15]) {
    if (games.length < k && k !== 5) break;
    const slice = games.slice(0, k);
    out.push(`${name}, ${slice.length} derniers : ${recordText(record(slice, teamId))}`);
  }
  if (tableSize >= 6) {
    const half = Math.ceil(tableSize / 2);
    const top = games.filter((g) => (rankOf(opponent(g, teamId)) ?? 0) >= 1 && rankOf(opponent(g, teamId))! <= half);
    const bottom = games.filter((g) => (rankOf(opponent(g, teamId)) ?? 0) > half);
    if (top.length >= 2 && bottom.length >= 2)
      out.push(`${name} contre la moitié haute : ${n2(record(top, teamId).ppm)} pt/match (${top.length} matchs) ; contre la moitié basse : ${n2(record(bottom, teamId).ppm)} pt/match (${bottom.length} matchs)`);
  }
  return out;
}

/** Moyenne d'une statistique produite et concédée par match, sur les derniers matchs qui l'ont. */
export function statAverage(games: Game[], teamId: string, key: string, take = 10): { made: number; conceded: number; n: number } | null {
  const rows = games.filter((g) => g.stats.some((s) => s.key === key)).slice(0, take);
  if (!rows.length) return null;
  let made = 0, conceded = 0;
  for (const g of rows) {
    const s = g.stats.find((x) => x.key === key)!;
    const home = g.homeTeamId === teamId;
    made += home ? s.home : s.away;
    conceded += home ? s.away : s.home;
  }
  return { made: made / rows.length, conceded: conceded / rows.length, n: rows.length };
}

/** Buts marqués et encaissés par tranche de 15 minutes, sur les matchs dont tous les buts sont datés. */
export function timeline(games: Game[], teamId: string): { n: number; scored: number[]; conceded: number[] } {
  const scored = [0, 0, 0, 0, 0, 0], conceded = [0, 0, 0, 0, 0, 0];
  let n = 0;
  for (const g of games) {
    if (g.goals.length !== g.homeScore + g.awayScore || !g.goals.length) {
      if (g.homeScore + g.awayScore === 0) n++;
      continue;
    }
    n++;
    const side = g.homeTeamId === teamId ? "HOME" : "AWAY";
    for (const goal of g.goals) {
      const i = Math.min(5, Math.max(0, Math.floor((Math.max(1, goal.minute) - 1) / 15)));
      (goal.side === side ? scored : conceded)[i]!++;
    }
  }
  return { n, scored, conceded };
}

const SLOTS = ["0-15", "16-30", "31-45", "46-60", "61-75", "76-90+"];
export function timelineLines(name: string, t: ReturnType<typeof timeline>): string[] {
  if (t.n < 4) return [];
  const total = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const peak = (a: number[]) => (total(a) ? SLOTS[a.indexOf(Math.max(...a))] : null);
  const first = t.scored.slice(0, 3).reduce((a, b) => a + b, 0), second = t.scored.slice(3).reduce((a, b) => a + b, 0);
  const late = t.conceded[5]!;
  return [
    `${name} (${t.n} matchs) : ${total(t.scored)} buts marqués, ${first} en première période et ${second} en seconde${peak(t.scored) ? ` ; tranche la plus prolifique ${peak(t.scored)}` : ""} ; ${total(t.conceded)} encaissés, dont ${late} après la 75e`,
  ];
}

/** Confrontations directes (les plus récentes d'abord) : bilan, buts, les deux marquent, plus de 2,5 buts. */
export function h2hLines(games: Game[], homeId: string, homeName: string, awayName: string): string[] {
  if (!games.length) return [];
  const r = record(games, homeId);
  const goals = games.reduce((a, g) => a + g.homeScore + g.awayScore, 0);
  const btts = games.filter((g) => g.homeScore > 0 && g.awayScore > 0).length;
  const over = games.filter((g) => g.homeScore + g.awayScore >= 3).length;
  const last = games[0]!;
  const lastYear = last.kickoff.getUTCFullYear();
  return [
    `Confrontations en base (${games.length}) : ${homeName} ${r.w} victoire${r.w > 1 ? "s" : ""}, ${r.d} nul${r.d > 1 ? "s" : ""}, ${awayName} ${r.l} victoire${r.l > 1 ? "s" : ""}`,
    `${n2(goals / games.length)} buts par match ; les deux marquent ${btts} fois sur ${games.length} ; plus de 2,5 buts ${over} fois sur ${games.length}`,
    `Dernière : ${last.homeTeamId === homeId ? homeName : awayName} ${last.homeScore}-${last.awayScore} ${last.homeTeamId === homeId ? awayName : homeName} (${lastYear})`,
  ];
}

/** Enjeu au classement : écart avec la tête, la 4e place et la zone de relégation (3 derniers). */
export function stakeLine(name: string, pos: number | null, points: number | null, table: { position: number; points: number }[]): string | null {
  if (pos === null || points === null || table.length < 8) return null;
  const at = (p: number) => table.find((s) => s.position === p)?.points ?? null;
  const first = at(1), fourth = at(4), safe = at(table.length - 3);
  const parts: string[] = [];
  if (pos === 1 && at(2) !== null) parts.push(`leader avec ${points - at(2)!} points d'avance`);
  else if (first !== null && pos <= 4) parts.push(`à ${first - points} points de la tête`);
  if (pos > 4 && fourth !== null && fourth - points <= 6) parts.push(`à ${fourth - points} points de la 4e place`);
  if (safe !== null && pos >= table.length - 5) parts.push(pos > table.length - 3 ? `relégable, à ${safe - points} points du maintien` : `${points - safe} points au-dessus de la zone rouge`);
  if (!parts.length) parts.push("milieu de tableau, enjeu comptable limité");
  return `${name} (${pos}e) : ${parts.join(", ")}`;
}

/** Charge de matchs : jours de repos, matchs sur 7, 14 et 30 jours. */
export function loadLine(name: string, kickoff: Date, dates: Date[]): string {
  if (!dates.length) return `${name} : calendrier récent non disponible`;
  const days = Math.floor((kickoff.getTime() - dates[0]!.getTime()) / 86400_000);
  const within = (d: number) => dates.filter((x) => kickoff.getTime() - x.getTime() <= d * 86400_000).length;
  return `${name} : ${days} jours de repos ; ${within(7)} matchs sur 7 jours, ${within(14)} sur 14, ${within(30)} sur 30`;
}

/** Statut d'un module selon la meilleure fiabilité de ses informations (niveau des actualités A–E). */
export function newsReliability(levels: string[]): Reliability {
  if (!levels.length) return "Indisponible";
  if (levels.includes("A")) return "Confirmé";
  if (levels.includes("B")) return "Fiable";
  if (levels.includes("C")) return "Probable";
  if (levels.includes("D")) return "Non vérifié";
  return "Incertain";
}

/** Lignes d'une moyenne de statistique, ou rien si la source ne la fournit pas. */
export function statLine(label: string, name: string, s: ReturnType<typeof statAverage>, digits: 1 | 2 = 1): string | null {
  if (!s) return null;
  const f = digits === 1 ? n1 : n2;
  return `${name} : ${f(s.made)} ${label} par match, ${f(s.conceded)} concédés (${s.n} matchs)`;
}

export const share = pct;
