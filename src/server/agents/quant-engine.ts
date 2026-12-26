/**
 * Moteur quantitatif du Lab, calculé par l'application (jamais par l'IA).
 *  - Probabilité marché : cotes moyennes des bookmakers (français par défaut), marge retirée (méthode de Shin).
 *  - Modèle : Poisson à forces d'attaque et de défense, calculées sur les matchs terminés en base (pondérés par la récence,
 *    rapportés au lieu du match) et sur le bilan de la saison, rapprochées de la moyenne quand l'échantillon est petit,
 *    avec l'avantage du terrain mesuré dans la ligue et la correction de Dixon-Coles sur les petits scores.
 *    Mesure (déc. 2026, 150 sélections 1X2) : écart moyen au marché 6,9 pts, contre 7,3 pour l'ancien modèle.
 *  - Probabilité retenue : celle du marché. Banc d'essai (scripts/backtest.ts, déc. 2026) sur 8 064 matchs de 7
 *    championnats et 4 saisons, chaque match vu avec ce qui était connu la veille : perte logarithmique 1X2 de 0,9580
 *    pour le marché (Shin), 0,9625 avec l'ancien mélange 75/25, 0,9959 pour le modèle de buts seul, 0,980 pour l'Elo
 *    seul ; aucun mélange ne fait mieux que le marché, quel que soit le poids. Le modèle reste affiché et sert de
 *    second avis (condition du pari de valeur), sans entrer dans la probabilité.
 *  - Valeur : seulement si l'espérance dépasse 3 %, que le modèle va dans le même sens et que la cote est récente.
 */

import type { CrossReport } from "./cross-league";

import { calibrate, type CalPoint } from "./calibration";

export const MARKET_WEIGHT = 1;
export const VALUE_MIN_EV = 0.03;
export const ODDS_FRESH_MS = 6 * 3600_000;
const HALF_LIFE_DAYS = 90;
const SHRINK_GAMES = 4;
export const DC_RHO = -0.08;
const MAX_GOALS = 10;

export interface PastMatch {
  date: Date;
  homeId: string;
  awayId: string;
  homeGoals: number;
  awayGoals: number;
}

export interface LeagueBase {
  /** buts moyens de l'équipe qui reçoit / qui se déplace, par match */
  home: number;
  away: number;
  games: number;
}

export interface TeamRates {
  /** force d'attaque et faiblesse défensive (1 = moyenne de la ligue), après pondération et rapprochement */
  attack: number;
  defense: number;
  /** nombre de matchs récents utilisés (non pondéré) */
  n: number;
}

/** Bilan de la saison (classement) : sert d'a priori quand l'historique en base est court. */
export interface SeasonRecord {
  played: number;
  goalsFor: number;
  goalsAgainst: number;
}

const SEASON_WEIGHT = 1.5;

const DEFAULT_BASE: LeagueBase = { home: 1.5, away: 1.2, games: 0 };

/** Moyennes de la ligue (buts domicile / extérieur) à partir de ses matchs terminés. */
export function leagueBase(matches: PastMatch[]): LeagueBase {
  if (matches.length < 20) return { ...DEFAULT_BASE, games: matches.length };
  const h = matches.reduce((a, m) => a + m.homeGoals, 0) / matches.length;
  const a = matches.reduce((s, m) => s + m.awayGoals, 0) / matches.length;
  return { home: h, away: a, games: matches.length };
}

/**
 * Forces d'une équipe : buts marqués / encaissés rapportés à ce qu'une équipe moyenne marque ou encaisse
 * au même endroit (domicile ou extérieur), pondérés par la récence (demi-vie 90 jours),
 * complétés par le bilan de la saison (classement) et rapprochés de la moyenne (4 matchs fictifs).
 */
export function teamRates(teamId: string, matches: PastMatch[], base: LeagueBase, now: Date, season?: SeasonRecord | null): TeamRates {
  let att = 0, def = 0, w = 0, n = 0;
  for (const m of matches) {
    const home = m.homeId === teamId;
    if (!home && m.awayId !== teamId) continue;
    const days = Math.max(0, (now.getTime() - m.date.getTime()) / 86400_000);
    const k = Math.pow(0.5, days / HALF_LIFE_DAYS);
    const gf = home ? m.homeGoals : m.awayGoals;
    const ga = home ? m.awayGoals : m.homeGoals;
    att += k * (gf / (home ? base.home : base.away));
    def += k * (ga / (home ? base.away : base.home));
    w += k;
    n++;
  }
  const perTeam = (base.home + base.away) / 2;
  if (season && season.played > 0) {
    const sw = SEASON_WEIGHT * season.played;
    att += sw * (season.goalsFor / season.played / perTeam);
    def += sw * (season.goalsAgainst / season.played / perTeam);
    w += sw;
  }
  return {
    attack: (att + SHRINK_GAMES) / (w + SHRINK_GAMES),
    defense: (def + SHRINK_GAMES) / (w + SHRINK_GAMES),
    n: n + (season?.played ?? 0),
  };
}

/** Match terminé avec ses tirs cadrés (fiche du match) : sert à mesurer la force des équipes sur les occasions. */
export interface ShotMatch {
  date: Date;
  homeId: string;
  awayId: string;
  homeSot: number;
  awaySot: number;
}

/**
 * Forces d'une équipe mesurées sur les tirs cadrés (créés / concédés), rapportées à la moyenne de la ligue au même
 * endroit, avec la même pondération par la récence et le même rapprochement de la moyenne que pour les buts.
 * Les tirs cadrés varient moins d'un match à l'autre que les buts : ils corrigent une série heureuse ou malheureuse.
 */
export function shotRates(teamId: string, matches: ShotMatch[], now: Date): TeamRates | null {
  if (matches.length < 20) return null;
  const bh = matches.reduce((a, m) => a + m.homeSot, 0) / matches.length;
  const ba = matches.reduce((a, m) => a + m.awaySot, 0) / matches.length;
  if (!(bh > 0 && ba > 0)) return null;
  let att = 0, def = 0, w = 0, n = 0;
  for (const m of matches) {
    const home = m.homeId === teamId;
    if (!home && m.awayId !== teamId) continue;
    const days = Math.max(0, (now.getTime() - m.date.getTime()) / 86400_000);
    const k = Math.pow(0.5, days / HALF_LIFE_DAYS);
    att += k * ((home ? m.homeSot : m.awaySot) / (home ? bh : ba));
    def += k * ((home ? m.awaySot : m.homeSot) / (home ? ba : bh));
    w += k;
    n++;
  }
  if (!n) return null;
  return { attack: (att + SHRINK_GAMES) / (w + SHRINK_GAMES), defense: (def + SHRINK_GAMES) / (w + SHRINK_GAMES), n };
}

/**
 * Part des tirs cadrés dans les forces. Mesure sur 14 500 matchs (12 ligues, football-data.co.uk 2023-2027, perte
 * logarithmique) : 1N2 1,0258 avec les buts seuls → 1,0181 à 0,6 ; plus de 2,5 buts 0,6943 → 0,6834.
 */
export const SHOT_WEIGHT = 0.6;
/** Matchs avec tirs cadrés à partir desquels leur part est pleine (moins : part réduite d'autant). */
const SHOT_FULL_GAMES = 6;

/** Forces mêlant buts et tirs cadrés (moyenne géométrique pondérée). Sans tirs cadrés : forces des buts telles quelles. */
export function blendShots(goals: TeamRates, shots: TeamRates | null, weight = SHOT_WEIGHT): TeamRates {
  if (!shots || weight <= 0) return goals;
  const w = weight * Math.min(1, shots.n / SHOT_FULL_GAMES);
  return {
    attack: Math.pow(goals.attack, 1 - w) * Math.pow(shots.attack, w),
    defense: Math.pow(goals.defense, 1 - w) * Math.pow(shots.defense, w),
    n: goals.n,
  };
}

function pmf(lambda: number, k: number) {
  let p = Math.exp(-lambda);
  for (let i = 1; i <= k; i++) p *= lambda / i;
  return p;
}

/** Correction de Dixon-Coles : les scores 0-0, 1-0, 0-1, 1-1 sont mal décrits par deux Poisson indépendantes. */
export function tau(i: number, j: number, lh: number, la: number, rho: number) {
  if (i === 0 && j === 0) return 1 - lh * la * rho;
  if (i === 0 && j === 1) return 1 + lh * rho;
  if (i === 1 && j === 0) return 1 + la * rho;
  if (i === 1 && j === 1) return 1 - rho;
  return 1;
}

export interface ScoreModel {
  lambdaHome: number;
  lambdaAway: number;
  matrix: number[][];
  sampleHome: number;
  sampleAway: number;
}

export function scoreModel(home: TeamRates, away: TeamRates, base: LeagueBase): ScoreModel {
  // force d'attaque × faiblesse défensive adverse, rapportées à la moyenne de la ligue
  const lh = Math.min(5, Math.max(0.15, home.attack * away.defense * base.home));
  const la = Math.min(5, Math.max(0.15, away.attack * home.defense * base.away));
  const matrix: number[][] = [];
  let sum = 0;
  for (let i = 0; i <= MAX_GOALS; i++) {
    matrix.push([]);
    for (let j = 0; j <= MAX_GOALS; j++) {
      const p = Math.max(0, pmf(lh, i) * pmf(la, j) * tau(i, j, lh, la, DC_RHO));
      matrix[i]!.push(p);
      sum += p;
    }
  }
  for (const row of matrix) for (let j = 0; j < row.length; j++) row[j]! /= sum;
  return { lambdaHome: lh, lambdaAway: la, matrix, sampleHome: home.n, sampleAway: away.n };
}

/** Probabilité d'une sélection d'après la matrice des scores ; null si le marché n'est pas couvert. */
export function modelProbability(model: ScoreModel, market: string, selection: string): number | null {
  const sumIf = (f: (i: number, j: number) => boolean) => {
    let p = 0;
    model.matrix.forEach((row, i) => row.forEach((v, j) => (f(i, j) ? (p += v) : 0)));
    return p;
  };
  if (market === "1X2") {
    if (selection === "1") return sumIf((i, j) => i > j);
    if (selection === "X") return sumIf((i, j) => i === j);
    if (selection === "2") return sumIf((i, j) => i < j);
    return null;
  }
  if (market === "Double chance") {
    const p1 = sumIf((i, j) => i > j);
    const px = sumIf((i, j) => i === j);
    const p2 = sumIf((i, j) => i < j);
    return selection === "1X" ? p1 + px : selection === "X2" ? px + p2 : selection === "12" ? p1 + p2 : null;
  }
  if (market === "Les deux équipes marquent") {
    const yes = sumIf((i, j) => i > 0 && j > 0);
    return selection === "Oui" ? yes : selection === "Non" ? 1 - yes : null;
  }
  const ou = /^(Plus|Moins) de (\d+(?:[.,]5))$/.exec(selection);
  if (market.startsWith("Plus/Moins") && ou) {
    const line = Number(ou[2]!.replace(",", "."));
    const over = sumIf((i, j) => i + j > line);
    return ou[1] === "Plus" ? over : 1 - over;
  }
  return null;
}

/**
 * Probabilités sans marge et marge du marché, par la méthode de Shin : la marge pèse davantage sur les outsiders,
 * que les bookmakers surestiment (mesure sur 8 064 matchs : annoncés à 7 %, ils gagnent 4 à 5 % du temps).
 * Plus juste que la simple normalisation proportionnelle sur les deux moitiés de l'historique.
 */
export function devig(prices: number[]) {
  const inv = prices.map((p) => 1 / p);
  const sum = inv.reduce((a, b) => a + b, 0);
  if (!(sum > 1) || prices.length < 2) return { margin: sum - 1, probs: inv.map((x) => x / sum) };
  const at = (z: number) => inv.map((x) => (Math.sqrt(z * z + (4 * (1 - z) * x * x) / sum) - z) / (2 * (1 - z)));
  let lo = 0, hi = 0.5;
  for (let i = 0; i < 60; i++) {
    const z = (lo + hi) / 2;
    if (at(z).reduce((a, b) => a + b, 0) > 1) lo = z;
    else hi = z;
  }
  const probs = at((lo + hi) / 2);
  const t = probs.reduce((a, b) => a + b, 0);
  return { margin: sum - 1, probs: probs.map((p) => p / t) };
}

/** Normalisation proportionnelle (marchés dont les issues se recouvrent, comme la double chance). */
export function devigProportional(prices: number[]) {
  const inv = prices.map((p) => 1 / p);
  const sum = inv.reduce((a, b) => a + b, 0);
  return { margin: sum - 1, probs: inv.map((x) => x / sum) };
}

export interface QuoteIn {
  market: string;
  selection: string;
  price: number;
  bookmaker: string;
  avgPrice?: number | null;
  winamax?: number | null;
  books?: number | null;
  fetchedAt?: Date | null;
}

export interface MatchIn {
  ref: string;
  id: string;
  label: string;
  home: string;
  away: string;
  competition: string;
  kickoff: Date;
  odds: QuoteIn[];
  model: ScoreModel | null;
  /** buteurs de la saison des deux équipes (football-data.org), pour le marché « Buteur » */
  scorers?: PlayerIn[];
  /** comparaison inter-championnats et contexte de la compétition */
  cross?: CrossReport | null;
}

export interface PlayerIn {
  name: string;
  side: "home" | "away";
  goals: number;
  penalties: number;
  /** part des buts de son équipe cette saison */
  share: number;
  /** chance qu'il joue, d'après les derniers matchs détaillés (absent : supposé jouer) */
  appear?: number;
  /** matchs détaillés observés, quand les buts viennent des fiches de match et non du classement des buteurs */
  recentGames?: number;
}

/** Joueur des données de la saison correspondant à un nom de cote (« Kylian Mbappé » / « K. Mbappe »). */
export function findPlayer(name: string, players: PlayerIn[]): PlayerIn | null {
  const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).filter(Boolean);
  const a = norm(name);
  const hits = players.filter((p) => {
    const b = norm(p.name);
    const lastA = a[a.length - 1];
    const lastB = b[b.length - 1];
    return !!lastA && lastA === lastB && (a.length === 1 || b.length === 1 || a[0]![0] === b[0]![0]);
  });
  return hits.length === 1 ? hits[0]! : null;
}

/** Probabilité qu'un joueur marque : chance qu'il joue × (1 − e^(−buts attendus de son équipe × sa part des buts)). */
export function scorerProbability(model: ScoreModel, p: PlayerIn) {
  const lambda = p.side === "home" ? model.lambdaHome : model.lambdaAway;
  return (p.appear ?? 1) * (1 - Math.exp(-lambda * p.share));
}

export interface Candidate {
  /** C1, C2… : référence utilisée par les spécialistes */
  ref: string;
  matchRef: string;
  matchId: string;
  matchLabel: string;
  competition: string;
  market: string;
  selection: string;
  /** meilleure cote disponible et son bookmaker */
  odds: number;
  bookmaker: string;
  winamax: number | null;
  books: number | null;
  /** probabilité du marché (marge retirée), du modèle, et probabilité retenue (mélange) */
  pMarket: number;
  pModel: number | null;
  pFinal: number;
  /** espérance par euro misé à la meilleure cote, avec la probabilité retenue */
  ev: number;
  value: boolean;
  fresh: boolean;
  margin: number;
  /** donnée factuelle utile au débat (ex. buts du joueur cette saison) */
  info?: string;
  /** option du catalogue sans cote relevée : `odds` est la cote juste */
  unpriced?: boolean;
}

/**
 * Candidats d'un ensemble de matchs : toutes les sélections d'un marché complet, avec probabilités et espérance.
 * Les sélections trop improbables (< 18 %) ou trop peu payantes (< 1,15) sont écartées pour garder une table lisible.
 */
export function buildCandidates(matches: MatchIn[], now: Date, cal?: Curves): Candidate[] {
  const out: Omit<Candidate, "ref">[] = [];
  for (const m of matches) {
    const byMarket = new Map<string, QuoteIn[]>();
    for (const q of m.odds) byMarket.set(q.market, [...(byMarket.get(q.market) ?? []), q]);
    for (const [market, qs] of byMarket) {
      if (market === "Buteur") {
        out.push(...scorerCandidates(m, qs, now));
        continue;
      }
      if (qs.length !== (market === "1X2" || market === "Double chance" ? 3 : 2)) continue;
      // probabilité marché : cote moyenne des bookmakers (plus représentative que la meilleure cote)
      const dv = (market === "Double chance" ? devigProportional : devig)(qs.map((q) => q.avgPrice ?? q.price));
      // double chance : chaque issue couvre deux résultats, les probabilités somment à 2
      const probs = market === "Double chance" ? dv.probs.map((p) => p * 2) : dv.probs;
      const margin = market === "Double chance" ? qs.reduce((a, q) => a + 1 / (q.avgPrice ?? q.price), 0) / 2 - 1 : dv.margin;
      qs.forEach((q, k) => {
        const pMarket = probs[k]!;
        const raw = m.model ? modelProbability(m.model, market, q.selection) : null;
        // modèle de buts trop sûr de lui sur l'historique : probabilité corrigée par le calibrage
        const pModel = raw !== null && cal ? calibrate(raw, cal.model) : raw;
        const pFinal = pModel === null ? pMarket : MARKET_WEIGHT * pMarket + (1 - MARKET_WEIGHT) * pModel;
        const ev = pFinal * q.price - 1;
        const fresh = !!q.fetchedAt && now.getTime() - q.fetchedAt.getTime() <= ODDS_FRESH_MS;
        const value = ev > VALUE_MIN_EV && pModel !== null && pModel > pMarket && fresh;
        if (pFinal < 0.18 || q.price < 1.15) return;
        out.push({
          matchRef: m.ref,
          matchId: m.id,
          matchLabel: m.label,
          competition: m.competition,
          market,
          selection: q.selection,
          odds: q.price,
          bookmaker: q.bookmaker,
          winamax: q.winamax ?? null,
          books: q.books ?? null,
          pMarket,
          pModel,
          pFinal,
          ev,
          value,
          fresh,
          margin,
        });
      });
    }
  }
  return out.map((c, i) => ({ ...c, ref: `C${i + 1}` }));
}

/** Courbes de calibrage (voir calibration.ts) : probabilités tirées des cotes, et du modèle de buts seul. */
export interface Curves {
  market: CalPoint[];
  model: CalPoint[];
}

const MAX_SCORER_CANDIDATES = 4;
/**
 * Marge estimée d'une cote « buteur » : le marché n'est pas complet (une cote par joueur), sa marge ne peut pas être
 * mesurée. Elle dépasse 20 % sur l'ensemble du marché ; sur les joueurs les plus probables (ceux retenus ici),
 * environ 15 %. Sans ce retrait, 1 / cote surestime la chance du joueur et fabrique de la fausse valeur.
 */
export const SCORER_MARGIN = 0.15;
/** chance de marquer retenue au plus pour un joueur (voir features/matches/player-bets.ts) */
export const SCORER_CAP = 0.35;

/**
 * Candidats « Buteur » : p_marché = (1 / cote moyenne) / (1 + marge estimée). Modèle : buts attendus de l'équipe ×
 * part des buts du joueur cette saison (ne sait pas si le joueur est titulaire). Joueur absent des données : pas de modèle.
 */
function scorerCandidates(m: MatchIn, qs: QuoteIn[], now: Date): Omit<Candidate, "ref">[] {
  return qs
    .map((q) => {
      const pMarket = 1 / (q.avgPrice ?? q.price) / (1 + SCORER_MARGIN);
      const player = m.scorers ? findPlayer(q.selection, m.scorers) : null;
      // plafonnée : sur les buteurs, un modèle seul surestime les gros chiffres
      const pModel = player && m.model ? Math.min(SCORER_CAP, scorerProbability(m.model, player)) : null;
      const pFinal = pModel === null ? pMarket : MARKET_WEIGHT * pMarket + (1 - MARKET_WEIGHT) * pModel;
      const ev = pFinal * q.price - 1;
      const fresh = !!q.fetchedAt && now.getTime() - q.fetchedAt.getTime() <= ODDS_FRESH_MS;
      return {
        matchRef: m.ref,
        matchId: m.id,
        matchLabel: m.label,
        competition: m.competition,
        market: "Buteur",
        selection: q.selection,
        odds: q.price,
        bookmaker: q.bookmaker,
        winamax: null,
        books: q.books ?? null,
        pMarket,
        pModel,
        pFinal,
        ev,
        value: ev > VALUE_MIN_EV && pModel !== null && pModel > pMarket && fresh,
        fresh,
        margin: SCORER_MARGIN,
        info: player
          ? `${player.goals} but${player.goals > 1 ? "s" : ""} ${player.recentGames ? `sur ses ${player.recentGames} derniers matchs détaillés` : "cette saison"}${player.penalties ? ` dont ${player.penalties} sur penalty` : ""}, ${Math.round(player.share * 100)} % des buts de ${player.side === "home" ? m.home : m.away}${player.appear !== undefined ? `, ${Math.round(player.appear * 100)} % de chance de jouer` : ""}`
          : "joueur absent du classement des buteurs de la saison",
      };
    })
    .filter((c) => c.pFinal >= 0.18 && c.odds >= 1.15)
    .sort((a, b) => b.pFinal - a.pFinal)
    .slice(0, MAX_SCORER_CANDIDATES);
}

/* ------------------------------------------------------------------ votes des spécialistes */

export type Vote = "POUR" | "CONTRE" | "VETO";
export interface CastVote {
  agentId: string;
  candidate: string;
  vote: Vote;
  reason: string;
}

/** Bilan des votes d'un candidat : soutien net (sert au classement, jamais à la probabilité affichée). */
export interface Support {
  score: number;
  veto: boolean;
  pour: string[];
  contre: string[];
}

export function tallyVotes(votes: CastVote[]): Map<string, Support> {
  const out = new Map<string, Support>();
  // un spécialiste compte une fois par candidat (son dernier vote)
  const last = new Map<string, CastVote>();
  for (const v of votes) last.set(`${v.agentId}|${v.candidate}`, v);
  for (const v of last.values()) {
    const s = out.get(v.candidate) ?? { score: 0, veto: false, pour: [], contre: [] };
    if (v.vote === "POUR") {
      s.score += 1;
      s.pour.push(v.agentId);
    } else {
      s.score -= 1;
      s.contre.push(v.agentId);
      if (v.vote === "VETO") s.veto = true;
    }
    out.set(v.candidate, s);
  }
  return out;
}

/* ------------------------------------------------------------------ construction du ticket */

export type Tier = "PRUDENT" | "EQUILIBRE" | "AUDACIEUX";

export const TIER_RULES: Record<Tier, { lo: number; hi: number; minP: number; maxLegs: number; minLegs: number }> = {
  PRUDENT: { lo: 1.4, hi: 1.95, minP: 0.55, maxLegs: 2, minLegs: 1 },
  EQUILIBRE: { lo: 1.95, hi: 3.6, minP: 0.3, maxLegs: 3, minLegs: 1 },
  AUDACIEUX: { lo: 3.6, hi: 10, minP: 0.1, maxLegs: 4, minLegs: 2 },
};

export interface TicketOption {
  tier: Tier;
  legs: Candidate[];
  odds: number;
  /** probabilité retenue du combiné (sélections supposées indépendantes, une par match) */
  p: number;
  ev: number;
  support: number;
  /** contraintes assouplies faute de mieux (dit honnêtement à l'utilisateur) */
  relaxed: boolean;
}

const SUPPORT_WEIGHT = 0.06;

/**
 * Pour chaque niveau, le meilleur combiné du point de vue de l'application :
 *  - PRUDENT : le plus probable ; ÉQUILIBRÉ et AUDACIEUX : la meilleure espérance.
 * Le soutien des spécialistes départage (bonus/malus), un veto exclut la sélection.
 * Au plus une sélection par match (pas de sélections contradictoires ou corrélées), options toutes différentes.
 */
export function buildTicket(cands: Candidate[], support: Map<string, Support>): TicketOption[] {
  const sup = (c: Candidate) => support.get(c.ref) ?? { score: 0, veto: false, pour: [], contre: [] };
  const pool = cands
    .filter((c) => !sup(c).veto)
    .sort((a, b) => sup(b).score - sup(a).score || b.pFinal - a.pFinal)
    .slice(0, 22);
  const used = new Set<string>();
  const options: TicketOption[] = [];
  for (const tier of ["PRUDENT", "EQUILIBRE", "AUDACIEUX"] as Tier[]) {
    const r = TIER_RULES[tier];
    const search = (minP: number, allowOpposed: boolean) => {
      let best: { legs: Candidate[]; score: number } | null = null;
      const walk = (start: number, cur: Candidate[], odds: number, p: number, s: number) => {
        if (cur.length >= r.minLegs && odds >= r.lo && odds < r.hi && p >= minP) {
          const key = cur.map((c) => c.ref).sort().join("+");
          if (!used.has(key)) {
            const ev = p * odds - 1;
            const score = (tier === "PRUDENT" ? Math.log(p) : ev) + SUPPORT_WEIGHT * s;
            if (!best || score > best.score) best = { legs: [...cur], score };
          }
        }
        if (cur.length >= r.maxLegs || odds >= r.hi) return;
        for (let i = start; i < pool.length; i++) {
          const c = pool[i]!;
          if (cur.some((x) => x.matchId === c.matchId)) continue;
          if (!allowOpposed && sup(c).score < 0) continue;
          cur.push(c);
          walk(i + 1, cur, odds * c.odds, p * c.pFinal, s + sup(c).score);
          cur.pop();
        }
      };
      walk(0, [], 1, 1, 0);
      return best as { legs: Candidate[]; score: number } | null;
    };
    let relaxed = false;
    let found = search(r.minP, false);
    if (!found) found = search(r.minP, true);
    if (!found) {
      relaxed = true;
      found = search(0, true);
    }
    if (!found) continue;
    used.add(found.legs.map((c) => c.ref).sort().join("+"));
    const odds = found.legs.reduce((a, c) => a * c.odds, 1);
    const p = found.legs.reduce((a, c) => a * c.pFinal, 1);
    options.push({ tier, legs: found.legs, odds, p, ev: p * odds - 1, support: found.legs.reduce((a, c) => a + sup(c).score, 0), relaxed });
  }
  return options;
}

/** Mise conseillée : quart de Kelly, plafonné à 2 % du capital ; 0 sans avantage mesuré. */
export function kellyStake(p: number, odds: number, capital: number) {
  const b = odds - 1;
  if (!(b > 0) || !(capital > 0)) return 0;
  const f = (p * b - (1 - p)) / b;
  if (f <= 0) return 0;
  return Math.round(Math.min(0.25 * f, 0.02) * capital * 100) / 100;
}

/** Joueur décisif d'un match dont le marché « Buteur » n'est pas encore ouvert chez les bookmakers. */
export interface DecisivePlayer {
  matchLabel: string;
  team: string;
  name: string;
  goals: number;
  penalties: number;
  /** probabilité de marquer selon le modèle (buts attendus de l'équipe × part des buts du joueur) */
  p: number;
}

/**
 * Pour chaque match sans cote buteur : le buteur le plus probable selon les données de la saison
 * (3 buts au moins, modèle de score disponible). Aucune cote n'est inventée : c'est une information à surveiller.
 */
export function decisivePlayers(matches: MatchIn[], candidates: Candidate[]): DecisivePlayer[] {
  const out: DecisivePlayer[] = [];
  for (const m of matches) {
    if (!m.model || !m.scorers?.length || candidates.some((c) => c.matchId === m.id && c.market === "Buteur")) continue;
    const best = m.scorers
      .filter((p) => p.goals >= 3)
      .map((p) => ({ p, prob: scorerProbability(m.model!, p) }))
      .sort((a, b) => b.prob - a.prob)[0];
    if (best)
      out.push({ matchLabel: m.label, team: best.p.side === "home" ? m.home : m.away, name: best.p.name, goals: best.p.goals, penalties: best.p.penalties, p: best.prob });
  }
  return out;
}
