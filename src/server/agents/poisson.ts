/**
 * Modèle de Poisson simple, calculé par l'application (pas par l'IA) à partir du classement réel.
 * Indicatif : il ignore compositions, blessures et calendrier. L'avantage du terrain est une hypothèse.
 */
export interface TeamRecord {
  played: number;
  goalsFor: number;
  goalsAgainst: number;
}

export const HOME_FACTOR = 1.1;
export const AWAY_FACTOR = 0.9;
export const MIN_GAMES = 5;

function pmf(lambda: number, k: number) {
  let p = Math.exp(-lambda);
  for (let i = 1; i <= k; i++) p *= lambda / i;
  return p;
}

export function poissonModel(home: TeamRecord, away: TeamRecord, leagueGoalsPerTeamGame: number) {
  if (home.played < MIN_GAMES || away.played < MIN_GAMES || !(leagueGoalsPerTeamGame > 0)) return null;
  const avg = leagueGoalsPerTeamGame;
  const att = (t: TeamRecord) => t.goalsFor / t.played / avg;
  const def = (t: TeamRecord) => t.goalsAgainst / t.played / avg;
  const lh = att(home) * def(away) * avg * HOME_FACTOR;
  const la = att(away) * def(home) * avg * AWAY_FACTOR;
  let p1 = 0, px = 0, p2 = 0, over25 = 0, btts = 0;
  for (let i = 0; i <= 10; i++) {
    for (let j = 0; j <= 10; j++) {
      const p = pmf(lh, i) * pmf(la, j);
      if (i > j) p1 += p;
      else if (i === j) px += p;
      else p2 += p;
      if (i + j > 2.5) over25 += p;
      if (i > 0 && j > 0) btts += p;
    }
  }
  const s = p1 + px + p2;
  return { lambdaHome: lh, lambdaAway: la, p1: p1 / s, px: px / s, p2: p2 / s, over25, btts };
}

/** Probabilités sans marge à partir des cotes d'un marché complet (normalisation proportionnelle). */
export function fairProbabilities(prices: number[]) {
  const inv = prices.map((p) => 1 / p);
  const sum = inv.reduce((a, b) => a + b, 0);
  return { margin: sum - 1, probs: inv.map((x) => x / sum) };
}
