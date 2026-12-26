/**
 * Paris buteur du Lab (partie pure, testée), avec garde-fous :
 * - seulement avec une vraie cote « Buteur » relevée (plus de « cote minimale » sans cote) ;
 * - seulement un titulaire probable (titulaire sur 70 % des derniers matchs, les trois derniers comptant double) ;
 * - chance ajustée : moitié modèle joueurs, moitié bookmakers (marge retirée), plafonnée à 35 % — sur les buteurs,
 *   un modèle seul surestime les gros chiffres ;
 * - et la cote doit payer au moins 5 % de plus que ce risque ajusté.
 */

export interface PlayerCandidate {
  playerRef: string;
  name: string;
  /** chance de marquer (modèle joueurs, brute) */
  score: number;
  /** part des derniers matchs commencés comme titulaire */
  startRate?: number;
  /** cote « Buteur » relevée, sinon null */
  scorerOdds: number | null;
  /** chance de marquer selon les bookmakers (marge estimée retirée), sinon null */
  marketScore?: number | null;
}

export interface PlayerBet {
  playerRef: string;
  name: string;
  side: "home" | "away";
  /** chance retenue (ajustée et plafonnée) */
  p: number;
  /** chance brute du modèle joueurs */
  raw: number;
  /** chance selon les bookmakers */
  market: number | null;
  /** cote juste (1 / p) */
  fair: number;
  odds: number;
  /** gain espéré par euro misé (p × cote − 1) */
  value: number;
  capped: boolean;
}

export const SCORER_CAP = 0.35;
export const MIN_START_RATE = 0.7;
const MIN_P = 0.15;
const MIN_VALUE = 0.05;

export function adjustedScore(raw: number, market: number | null | undefined) {
  const blend = market != null ? (raw + market) / 2 : raw;
  return { p: Math.min(SCORER_CAP, blend), capped: blend > SCORER_CAP };
}

export function playerBets(players: { home: PlayerCandidate[]; away: PlayerCandidate[] }, limit = 2): PlayerBet[] {
  const all = [...players.home.map((p) => ({ ...p, side: "home" as const })), ...players.away.map((p) => ({ ...p, side: "away" as const }))];
  return all
    .filter((p) => p.scorerOdds && p.score > 0 && (p.startRate ?? 0) >= MIN_START_RATE)
    .map((p): PlayerBet => {
      const { p: adj, capped } = adjustedScore(p.score, p.marketScore);
      return { playerRef: p.playerRef, name: p.name, side: p.side, p: adj, raw: p.score, market: p.marketScore ?? null, fair: 1 / adj, odds: p.scorerOdds!, value: adj * p.scorerOdds! - 1, capped };
    })
    .filter((b) => b.p >= MIN_P && b.value >= MIN_VALUE)
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
}

const pc = (p: number) => `${Math.round(p * 100)}\u00a0%`;
/** « titulaire probable · Lab 34 % (modèle 43 %, bookmakers 25 %) » */
export const scorerLine = (b: PlayerBet) => `titulaire probable · Lab ${pc(b.p)} (modèle ${pc(b.raw)}${b.market != null ? `, bookmakers ${pc(b.market)}` : ""})`;
