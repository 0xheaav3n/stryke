/**
 * Paris joueurs du Lab (partie pure, testée) : parmi les joueurs à surveiller d'un match (modèle joueurs), les
 * « buteur » dont la cote du bookmaker paie plus que la chance estimée ; à défaut de cote, le joueur le plus
 * susceptible de marquer, avec sa cote juste à comparer chez son bookmaker.
 */

export interface PlayerCandidate {
  playerRef: string;
  name: string;
  /** chance de marquer (modèle joueurs) */
  score: number;
  /** cote « Buteur » relevée, sinon null */
  scorerOdds: number | null;
}

export interface PlayerBet {
  playerRef: string;
  name: string;
  side: "home" | "away";
  p: number;
  /** cote juste (1 / p) */
  fair: number;
  odds: number | null;
  /** gain espéré par euro misé (p × cote − 1), null sans cote */
  value: number | null;
}

const MIN_P = 0.2;
const MIN_VALUE = 0.05;
const MIN_P_UNPRICED = 0.3;

export function playerBets(players: { home: PlayerCandidate[]; away: PlayerCandidate[] }, limit = 2): PlayerBet[] {
  const all = [...players.home.map((p) => ({ ...p, side: "home" as const })), ...players.away.map((p) => ({ ...p, side: "away" as const }))].filter((p) => p.score > 0);
  const bet = (p: (typeof all)[number]): PlayerBet => ({
    playerRef: p.playerRef,
    name: p.name,
    side: p.side,
    p: p.score,
    fair: 1 / p.score,
    odds: p.scorerOdds,
    value: p.scorerOdds ? p.score * p.scorerOdds - 1 : null,
  });
  const priced = all
    .filter((p) => p.scorerOdds && p.score >= MIN_P && p.score * p.scorerOdds - 1 >= MIN_VALUE)
    .map(bet)
    .sort((a, b) => b.value! - a.value!);
  if (priced.length) return priced.slice(0, limit);
  const best = all.filter((p) => !p.scorerOdds && p.score >= MIN_P_UNPRICED).sort((a, b) => b.score - a.score)[0];
  return best ? [bet(best)] : [];
}
