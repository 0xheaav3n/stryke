/**
 * Modèle joueurs (partie pure, testée) : chance de marquer, de cadrer au moins un tir et de donner une passe décisive,
 * à partir des derniers matchs détaillés de son équipe (fiches ESPN) et des buts attendus de son équipe pour ce match.
 *
 * - Présence : part des derniers matchs où il a joué (titulaire ou entré), les plus récents comptant double ;
 *   absent des deux derniers matchs : chance de jouer divisée par deux (blessure, suspension, mise à l'écart).
 * - Part des buts (et des passes) : ses buts sur les buts de son équipe quand il joue, rapprochée de la moyenne de
 *   son poste tant que l'échantillon est petit.
 * - Tirs cadrés : sa moyenne par match joué, rapprochée de celle de son poste, ajustée au contexte offensif du match
 *   (buts attendus de son équipe face à sa moyenne).
 * Chances = présence × (1 − e^(−intensité)) : un joueur qui ne joue pas ne marque pas.
 */

export interface PlayerGameLine {
  starter: boolean;
  goals: number;
  assists: number;
  shotsOnTarget: number;
}

/** Un match récent de l'équipe (du plus ancien au plus récent) et la ligne du joueur s'il a joué. */
export interface TeamGameForPlayer {
  teamGoals: number;
  line: PlayerGameLine | null;
}

export interface PlayerProps {
  /** chance de jouer (titulaire ou entré) */
  appear: number;
  /** titulaire dans la plupart des derniers matchs */
  regular: boolean;
  /** part des derniers matchs commencés comme titulaire (les trois derniers comptent double) */
  startRate: number;
  /** part des buts de l'équipe quand il joue (rapprochée de son poste) */
  goalShare: number;
  score: number;
  shotOnTarget: number;
  assist: number;
  /** matchs joués sur l'échantillon */
  played: number;
  games: number;
}

type Pos = "FW" | "MF" | "DF" | "GK";
const PRIOR: Record<Pos, { goal: number; assist: number; sot: number }> = {
  FW: { goal: 0.2, assist: 0.1, sot: 0.9 },
  MF: { goal: 0.07, assist: 0.09, sot: 0.35 },
  DF: { goal: 0.03, assist: 0.04, sot: 0.15 },
  GK: { goal: 0, assist: 0, sot: 0 },
};
/** buts d'équipe « fictifs » pour rapprocher une part de buts de celle du poste */
const SHARE_PRIOR_GOALS = 5;
/** matchs fictifs pour rapprocher une moyenne de tirs cadrés de celle du poste */
const SOT_PRIOR_GAMES = 3;

export function playerProps(
  games: TeamGameForPlayer[],
  position: string | null,
  /** buts attendus de son équipe pour ce match, et sa moyenne habituelle */
  teamLambda: number,
  teamAverageGoals: number,
): PlayerProps | null {
  if (!games.length) return null;
  const pos: Pos = position === "FW" || position === "MF" || position === "DF" || position === "GK" ? position : "MF";
  const prior = PRIOR[pos];
  const n = games.length;
  // présence : les trois derniers matchs comptent double
  let w = 0, appearW = 0, startW = 0;
  games.forEach((g, i) => {
    const k = i >= n - 3 ? 2 : 1;
    w += k;
    if (g.line) appearW += k;
    if (g.line?.starter) startW += k;
  });
  let appear = appearW / w;
  const missedLastTwo = n >= 3 && !games[n - 1]!.line && !games[n - 2]!.line;
  if (missedLastTwo) appear /= 2;
  const played = games.filter((g) => g.line);
  const startRate = startW / w;
  if (!played.length) return { appear, regular: false, startRate, goalShare: prior.goal, score: 0, shotOnTarget: 0, assist: 0, played: 0, games: n };

  const teamGoals = played.reduce((a, g) => a + g.teamGoals, 0);
  const goals = played.reduce((a, g) => a + g.line!.goals, 0);
  const assists = played.reduce((a, g) => a + g.line!.assists, 0);
  const sot = played.reduce((a, g) => a + g.line!.shotsOnTarget, 0);
  const goalShare = Math.min(0.8, (goals + SHARE_PRIOR_GOALS * prior.goal) / (teamGoals + SHARE_PRIOR_GOALS));
  const assistShare = Math.min(0.6, (assists + SHARE_PRIOR_GOALS * prior.assist) / (teamGoals + SHARE_PRIOR_GOALS));
  const sotRate = (sot + SOT_PRIOR_GAMES * prior.sot) / (played.length + SOT_PRIOR_GAMES);
  const context = teamAverageGoals > 0 ? Math.min(1.6, Math.max(0.6, teamLambda / teamAverageGoals)) : 1;

  return {
    appear,
    regular: startRate >= 0.6,
    startRate,
    goalShare,
    score: appear * (1 - Math.exp(-teamLambda * goalShare)),
    shotOnTarget: appear * (1 - Math.exp(-sotRate * context)),
    assist: appear * (1 - Math.exp(-teamLambda * assistShare)),
    played: played.length,
    games: n,
  };
}

/** Cote juste (sans marge) d'une chance. */
export const fairOdds = (p: number) => (p > 0 ? 1 / p : null);

export interface DetailedTeamGame {
  teamGoals: number;
  players: { playerRef: string; name: string; position: string | null; starter: boolean; goals: number; assists: number; shotsOnTarget: number }[];
}

export interface RankedPlayer extends PlayerProps {
  playerRef: string;
  name: string;
  position: string | null;
}

/**
 * Chances de tous les joueurs de champ vus dans les derniers matchs détaillés de l'équipe (du plus ancien au plus
 * récent), classés par chance de marquer. Poste : le plus fréquent hors banc.
 */
export function teamPlayerProps(games: DetailedTeamGame[], teamLambda: number, teamAverageGoals: number, limit = 8): RankedPlayer[] {
  const refs = new Map<string, { name: string; pos: Map<string, number> }>();
  for (const g of games)
    for (const p of g.players) {
      const r = refs.get(p.playerRef) ?? { name: p.name, pos: new Map<string, number>() };
      r.name = p.name;
      if (p.position && p.position !== "SUB") r.pos.set(p.position, (r.pos.get(p.position) ?? 0) + 1);
      refs.set(p.playerRef, r);
    }
  const out: RankedPlayer[] = [];
  for (const [ref, r] of refs) {
    const position = [...r.pos.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    if (position === "GK") continue;
    const series = games.map((g) => {
      const l = g.players.find((p) => p.playerRef === ref);
      return { teamGoals: g.teamGoals, line: l ? { starter: l.starter, goals: l.goals, assists: l.assists, shotsOnTarget: l.shotsOnTarget } : null };
    });
    const p = playerProps(series, position, teamLambda, teamAverageGoals);
    if (p && p.played > 0) out.push({ ...p, playerRef: ref, name: r.name, position });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}
