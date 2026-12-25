import { ELO_HOME, eloModel, type EloRow } from "./elo";
import { modelProbability, type ScoreModel, type TeamRates } from "./quant-engine";

/*
 * Cross-League & Competition Intelligence : comparer deux clubs de championnats, de divisions et de pays différents
 * sur une échelle commune, et adapter le modèle au contexte du match (coupe, Europe, aller-retour, terrain neutre).
 *
 * Principe : le niveau administratif (division) n'est jamais une pénalité fixe. La force vient
 *  - de l'Elo ClubElo du club (échelle commune à toute l'Europe, nourrie par les matchs européens et de coupe),
 *  - de la force mesurée de son championnat (moyenne Elo des clubs de cette division, avec son incertitude),
 *  - de ses performances en championnat (buts marqués et encaissés rapportés à la ligue), traduites en points Elo.
 * Fonctions pures, testées.
 */

/* ------------------------------------------------------------------ compétitions */

export type CompType = "LEAGUE" | "DOMESTIC_CUP" | "UCL" | "UEL" | "UECL" | "INTERNATIONAL" | "OTHER";

export interface CompInfo {
  code: string;
  type: CompType;
  /** pays ClubElo (ENG, FRA…), null pour une compétition européenne ou internationale */
  country: string | null;
  /** division (1 = première) pour un championnat */
  level: number | null;
  label: string;
}

const LEAGUES: Record<string, [string, number]> = {
  PL: ["ENG", 1], ELC: ["ENG", 2], PD: ["ESP", 1], SD: ["ESP", 2], SA: ["ITA", 1], SB: ["ITA", 2], BL1: ["GER", 1], BL2: ["GER", 2],
  FL1: ["FRA", 1], FL2: ["FRA", 2], DED: ["NED", 1], PPL: ["POR", 1], BE1: ["BEL", 1], BSA: ["BRA", 1],
  DSL: ["DEN", 1], SPFL: ["SCO", 1], SAU: ["KSA", 1],
};
const CUPS: Record<string, string> = { CDF: "FRA", EFL: "ENG", FAC: "ENG", CDR: "ESP", CIT: "ITA", DFB: "GER", KNVB: "NED", TCP: "POR" };
const TYPE_LABEL: Record<CompType, string> = {
  LEAGUE: "championnat",
  DOMESTIC_CUP: "coupe nationale",
  UCL: "Ligue des champions",
  UEL: "Ligue Europa",
  UECL: "Ligue Conférence",
  INTERNATIONAL: "compétition internationale",
  OTHER: "compétition",
};

/** Nature d'une compétition à partir de son code (« fd-c-CL ») ou, à défaut, de son nom. */
export function classifyCompetition(sourceRef: string, name = ""): CompInfo {
  const code = sourceRef.replace(/^fd-c-/, "").toUpperCase();
  const info = (type: CompType, country: string | null = null, level: number | null = null): CompInfo => ({ code, type, country, level, label: TYPE_LABEL[type] });
  if (LEAGUES[code]) return info("LEAGUE", LEAGUES[code]![0], LEAGUES[code]![1]);
  if (CUPS[code]) return info("DOMESTIC_CUP", CUPS[code]);
  if (code === "CL" || /champions/i.test(name)) return info("UCL");
  if (code === "EL" || /europa league|ligue europa/i.test(name)) return info("UEL");
  if (code === "ECL" || /conference|conférence/i.test(name)) return info("UECL");
  if (["WC", "EC", "NL"].includes(code) || /world cup|coupe du monde|euro\b|nations/i.test(name)) return info("INTERNATIONAL");
  if (/coupe|cup|pokal|copa|coppa|taça|beker/i.test(name)) return info("DOMESTIC_CUP");
  return info("OTHER");
}

export type Stage = "LEAGUE" | "LEAGUE_PHASE" | "PLAYOFF" | "KNOCKOUT" | "FINAL";

/** Phase de la rencontre d'après le libellé du tour (« Huitièmes de finale », « Barrages », « Journée 12 »…). */
export function stageOf(comp: CompInfo, round: string | null | undefined): Stage {
  const r = (round ?? "").toLowerCase();
  if (/finale\b/.test(r) && !/(demi|quart|huiti|seizi|1\/)/.test(r)) return "FINAL";
  if (/barrage|play-?off/.test(r)) return "PLAYOFF";
  if (/phase de ligue|league stage|groupe|group/.test(r)) return "LEAGUE_PHASE";
  if (/demi|quart|huiti|seizi|tour|round|1\/\d+/.test(r)) return "KNOCKOUT";
  if (comp.type === "LEAGUE") return "LEAGUE";
  if (comp.type === "DOMESTIC_CUP") return "KNOCKOUT";
  return "LEAGUE_PHASE";
}

export interface MatchContext {
  comp: CompInfo;
  stage: Stage;
  /** match à élimination directe (un vainqueur doit sortir : prolongations, tirs au but) */
  knockout: boolean;
  /** aller-retour : 1 = aller, 2 = retour ; null = match unique */
  leg: 1 | 2 | null;
  /** retour : avance de l'équipe qui reçoit au match aller (buts), null sinon */
  firstLegLead: number | null;
  firstLegScore: string | null;
  neutral: boolean;
  /** hypothèses faites faute de source (affichées telles quelles) */
  assumptions: string[];
}

/**
 * Contexte de la rencontre. Le match aller est cherché parmi les matchs de la même compétition entre les deux clubs
 * (domicile et extérieur inversés, moins de 45 jours avant). Nos sources ne disent pas si le terrain est neutre :
 * on le suppose pour une finale européenne et on l'écrit.
 */
export function matchContext(
  comp: CompInfo,
  round: string | null | undefined,
  previous: { homeIsOurAway: boolean; homeScore: number | null; awayScore: number | null; daysBefore: number }[],
): MatchContext {
  const stage = stageOf(comp, round);
  const assumptions: string[] = [];
  const european = comp.type === "UCL" || comp.type === "UEL" || comp.type === "UECL";
  const knockout = stage === "PLAYOFF" || stage === "KNOCKOUT" || stage === "FINAL";
  const first = previous.find((p) => p.homeIsOurAway && p.daysBefore > 0 && p.daysBefore <= 45);
  let leg: 1 | 2 | null = null;
  let firstLegLead: number | null = null;
  let firstLegScore: string | null = null;
  if (knockout && stage !== "FINAL" && first) {
    leg = 2;
    if (first.homeScore !== null && first.awayScore !== null) {
      // au match aller, notre équipe à domicile jouait à l'extérieur
      firstLegLead = first.awayScore - first.homeScore;
      firstLegScore = `${first.homeScore}-${first.awayScore}`;
    }
  } else if (knockout && european && stage !== "FINAL") {
    leg = 1;
    assumptions.push("match aller supposé (tour européen à élimination directe en deux matchs)");
  }
  const neutral = stage === "FINAL" && (european || comp.type === "DOMESTIC_CUP" || comp.type === "INTERNATIONAL");
  if (neutral) assumptions.push("finale supposée sur terrain neutre (pas d'avantage du terrain)");
  return { comp, stage, knockout: knockout && leg !== 1, leg, firstLegLead, firstLegScore, neutral, assumptions };
}

/* ------------------------------------------------------------------ force des championnats */

export interface LeagueStrength {
  country: string;
  level: number;
  /** Elo moyen des clubs de la division */
  mean: number;
  sd: number;
  n: number;
  /** erreur type de la moyenne (incertitude de l'indice) */
  se: number;
}

/** Indice de force de chaque championnat et division : moyenne Elo de ses clubs (ClubElo, recalculé chaque jour). */
export function leagueStrengths(rows: EloRow[]): Map<string, LeagueStrength> {
  const groups = new Map<string, EloRow[]>();
  for (const r of rows) {
    if (!r.country) continue;
    const k = `${r.country}-${r.level}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const out = new Map<string, LeagueStrength>();
  for (const [k, g] of groups) {
    if (g.length < 4) continue;
    const mean = g.reduce((a, r) => a + r.elo, 0) / g.length;
    const sd = Math.sqrt(g.reduce((a, r) => a + (r.elo - mean) ** 2, 0) / (g.length - 1));
    out.set(k, { country: g[0]!.country, level: g[0]!.level, mean, sd, n: g.length, se: sd / Math.sqrt(g.length) });
  }
  return out;
}

/** Rang de chaque championnat (du plus fort au plus faible) parmi ceux connus. */
export const leagueRank = (all: Map<string, LeagueStrength>, k: string) =>
  [...all.values()].sort((a, b) => b.mean - a.mean).findIndex((l) => `${l.country}-${l.level}` === k) + 1 || null;

/* ------------------------------------------------------------------ CLSI */

const EVEN_BASE = { home: 1.3, away: 1.3 };

function solveRatio(r: number): number {
  let lo = -800, hi = 800;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    const m = eloModel(1500 + mid, 1500, EVEN_BASE, 0);
    if (m.lambdaHome / m.lambdaAway < r) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
/** Table précalculée (rapports de 0,25 à 4, pas logarithmique), interpolée : le calcul exact est coûteux. */
const STEPS = 64;
let table: number[] | null = null;

/**
 * Écart Elo équivalent à un rapport de buts (marqués / encaissés face à un adversaire moyen) : l'écart pour lequel
 * le modèle Elo, sur terrain neutre, donne ce rapport de buts attendus.
 */
export function eloFromGoalRatio(ratio: number): number {
  table ??= Array.from({ length: STEPS + 1 }, (_, i) => solveRatio(Math.pow(4, (2 * i) / STEPS - 1)));
  const x = ((Math.log(Math.min(4, Math.max(0.25, ratio))) / Math.log(4) + 1) / 2) * STEPS;
  const i = Math.min(STEPS - 1, Math.floor(x));
  return table[i]! + (x - i) * (table[i + 1]! - table[i]!);
}

export interface TeamInput {
  name: string;
  elo: EloRow | null;
  /** championnat national du club (pays ClubElo, division) si connu */
  league: { country: string; level: number } | null;
  /** forces en championnat (1 = moyenne de la ligue), matchs récents en base */
  rates: TeamRates | null;
}

export type ClsiSource = "ClubElo + performances" | "ClubElo" | "performances + force de la ligue" | "force de la ligue seule" | "aucune donnée";

export interface Clsi {
  name: string;
  /** indice sur l'échelle Elo commune */
  value: number;
  /** écart type (incertitude) en points */
  sd: number;
  source: ClsiSource;
  country: string | null;
  level: number | null;
  league: LeagueStrength | null;
  /** buts marqués / encaissés attendus face à un club européen moyen de première division, terrain neutre */
  attack: number | null;
  defence: number | null;
  /** matchs récents en base */
  games: number;
}

/**
 * Poids des performances récentes face à l'Elo (scripts/backtest-clsi.ts, déc. 2026, 15 043 matchs de 12 championnats
 * de 1re et 2e division) : réglé sur la première moitié dans le temps (0,2 parmi 0 à 1), mesuré sur la seconde :
 * perte logarithmique 1X2 de 1,0164 contre 1,0186 pour l'Elo seul, meilleur ou égal dans les 12 championnats, les deux
 * divisions, chaque tranche d'écart de force et d'incertitude. Le marché (0,9965) reste meilleur : quand une cote
 * existe, sa probabilité prime ; le CLSI sert pour les matchs et paris sans cote et comme second avis.
 */
export const PERF_WEIGHT = 0.2;
const SD_CLUBELO = 30;
const SD_PERF = 90;

/**
 * Cross-League Strength Index : force du club sur l'échelle Elo commune.
 * Avec ClubElo : (1 − w) × Elo + w × (force de la ligue + performances traduites en Elo).
 * Sans ClubElo : force de la ligue + performances, avec une incertitude plus large ; sans rien : bloqué (sd très grand).
 */
export function clsi(t: TeamInput, strengths: Map<string, LeagueStrength>, reference: number, w = PERF_WEIGHT): Clsi {
  const country = t.elo?.country ?? t.league?.country ?? null;
  const level = t.elo?.level ?? t.league?.level ?? null;
  const league = country && level ? (strengths.get(`${country}-${level}`) ?? null) : null;
  const perf = t.rates && t.rates.n >= 3 ? eloFromGoalRatio(t.rates.attack / t.rates.defense) : null;
  const shrink = t.rates ? Math.min(1, t.rates.n / 10) : 0;
  const perfAbs = league && perf !== null ? league.mean + perf * shrink : null;
  let value: number, sd: number, source: ClsiSource;
  if (t.elo && perfAbs !== null) {
    value = (1 - w) * t.elo.elo + w * perfAbs;
    sd = SD_CLUBELO;
    source = "ClubElo + performances";
  } else if (t.elo) {
    value = t.elo.elo;
    sd = SD_CLUBELO;
    source = "ClubElo";
  } else if (perfAbs !== null && league) {
    value = perfAbs;
    sd = Math.sqrt(SD_PERF ** 2 + league.se ** 2);
    source = "performances + force de la ligue";
  } else if (league) {
    value = league.mean;
    sd = Math.sqrt(league.sd ** 2 + league.se ** 2);
    source = "force de la ligue seule";
  } else {
    value = reference;
    sd = 400;
    source = "aucune donnée";
  }
  // attaque et défense sur l'échelle commune : la force de la ligue fixe le niveau, le club se situe dans sa ligue
  let attack: number | null = null, defence: number | null = null;
  if (league) {
    const env = eloModel(league.mean, reference, EVEN_BASE, 0);
    attack = env.lambdaHome * (t.rates && t.rates.n >= 3 ? t.rates.attack : 1);
    defence = env.lambdaAway * (t.rates && t.rates.n >= 3 ? t.rates.defense : 1);
  }
  return { name: t.name, value, sd, source, country, level, league, attack, defence, games: t.rates?.n ?? 0 };
}

/** Niveau de référence : Elo moyen des premières divisions connues (un club européen moyen de première division). */
export function referenceLevel(strengths: Map<string, LeagueStrength>) {
  const top = [...strengths.values()].filter((l) => l.level === 1);
  return top.length ? top.reduce((a, l) => a + l.mean, 0) / top.length : 1550;
}

/* ------------------------------------------------------------------ modèle du match */

/**
 * Modèle de scores inter-championnats : l'écart de force vient du seul CLSI (pas de double comptage) ; les notes
 * d'attaque et de défense fixent seulement le volume de buts attendu. Avantage du terrain nul sur terrain neutre.
 */
export function crossModel(h: Clsi, a: Clsi, ctx: Pick<MatchContext, "neutral">): ScoreModel {
  const vol = h.attack !== null && a.attack !== null && h.defence !== null && a.defence !== null ? h.attack * a.defence + a.attack * h.defence : 2.6;
  const total = Math.min(4.2, Math.max(1.6, vol));
  return eloModel(h.value, a.value, { home: total / 2, away: total / 2 }, ctx.neutral ? 0 : ELO_HOME);
}

function pmf(l: number, n = 8) {
  const out = [Math.exp(-l)];
  for (let k = 1; k <= n; k++) out.push((out[k - 1]! * l) / k);
  return out;
}

/**
 * Probabilité que l'équipe qui reçoit se qualifie : 90 minutes (score du modèle + avance du match aller), puis
 * prolongations (un tiers des buts attendus), puis tirs au but (50 %, aucune donnée fiable pour mieux faire).
 * Pas de règle des buts à l'extérieur (abandonnée par l'UEFA en 2021).
 */
export function qualification(m: ScoreModel, lead = 0) {
  let win = 0, draw = 0;
  m.matrix.forEach((row, i) => row.forEach((v, j) => (i - j + lead > 0 ? (win += v) : i - j + lead === 0 ? (draw += v) : 0)));
  const eh = pmf(m.lambdaHome / 3), ea = pmf(m.lambdaAway / 3);
  let etWin = 0, etDraw = 0;
  eh.forEach((x, i) => ea.forEach((y, j) => (i > j ? (etWin += x * y) : i === j ? (etDraw += x * y) : 0)));
  const s = eh.reduce((a, b) => a + b, 0) * ea.reduce((a, b) => a + b, 0);
  const extra = draw * ((etWin + etDraw * 0.5) / s);
  return { regular: win, extraTime: draw, total: win + extra };
}

/* ------------------------------------------------------------------ écarts et incertitude */

export interface Gap {
  /** écart de divisions (0 = même niveau) et pays différents */
  divisions: number | null;
  sameCountry: boolean | null;
  /** écart de force des deux championnats (points Elo) */
  leagueGap: number | null;
  /** écart de force des deux clubs (CLSI, points Elo), positif = l'équipe qui reçoit est plus forte */
  strengthGap: number;
}

export function gapOf(h: Clsi, a: Clsi): Gap {
  return {
    divisions: h.level !== null && a.level !== null ? Math.abs(h.level - a.level) : null,
    sameCountry: h.country && a.country ? h.country === a.country : null,
    leagueGap: h.league && a.league ? h.league.mean - a.league.mean : null,
    strengthGap: h.value - a.value,
  };
}

export type Confidence = "élevée" | "moyenne" | "faible" | "insuffisante";

export interface Uncertainty {
  confidence: Confidence;
  /** probabilité de victoire de l'équipe qui reçoit (90 min) et son intervalle à 80 % */
  pHome: number;
  low: number;
  high: number;
  /** matchs exploitables en base (les deux équipes) */
  games: number;
  /** part des indicateurs disponibles */
  coverage: number;
  missing: string[];
}

/**
 * Incertitude d'une comparaison : l'intervalle vient de l'incertitude des deux indices (± 1,28 écart type, 80 %) ;
 * la confiance baisse avec l'écart type et avec la couverture des données. « insuffisante » : aucune base fiable.
 */
export function uncertainty(h: Clsi, a: Clsi, ctx: Pick<MatchContext, "neutral">, indicators: Record<string, boolean>): Uncertainty {
  const sd = Math.sqrt(h.sd ** 2 + a.sd ** 2);
  const at = (shift: number) => modelProbability(crossModel({ ...h, value: h.value + shift }, a, ctx), "1X2", "1")!;
  const pHome = at(0), low = at(-1.28 * sd), high = at(1.28 * sd);
  const keys = Object.keys(indicators);
  const missing = keys.filter((k) => !indicators[k]);
  const coverage = keys.length ? (keys.length - missing.length) / keys.length : 0;
  let confidence: Confidence = sd <= 50 ? "élevée" : sd <= 100 ? "moyenne" : sd <= 200 ? "faible" : "insuffisante";
  if (coverage < 0.5 && confidence === "élevée") confidence = "moyenne";
  if (coverage < 0.3 && confidence !== "insuffisante") confidence = "faible";
  return { confidence, pHome, low: Math.min(low, high), high: Math.max(low, high), games: h.games + a.games, coverage, missing };
}

/* ------------------------------------------------------------------ effectifs */

/**
 * Stabilité des compositions : part des titulaires conservés d'un match au suivant (5 derniers matchs avec
 * composition connue). Null sans données.
 */
export function lineupStability(lineups: string[][]): { share: number; matches: number } | null {
  const xs = lineups.filter((l) => l.length >= 9).slice(0, 6);
  if (xs.length < 2) return null;
  let kept = 0, total = 0;
  for (let i = 1; i < xs.length; i++) {
    const prev = new Set(xs[i]!);
    kept += xs[i - 1]!.filter((p) => prev.has(p)).length;
    total += xs[i - 1]!.length;
  }
  return { share: kept / total, matches: xs.length };
}

/* ------------------------------------------------------------------ rapport complet */

export interface CrossReport {
  ctx: MatchContext;
  home: Clsi;
  away: Clsi;
  gap: Gap;
  unc: Uncertainty;
  /** les deux clubs ne jouent pas dans le même championnat, ou le match n'est pas un match de championnat */
  crossLeague: boolean;
  model: ScoreModel;
  p: { home: number; draw: number; away: number };
  /** qualification de l'équipe qui reçoit (match à élimination directe ou retour), null sinon */
  qualify: number | null;
  squad: { home: { share: number; matches: number } | null; away: { share: number; matches: number } | null };
  /** nombre de championnats dont la force est connue (pour situer le rang) */
  leagues: number;
  leagueRanks: { home: number | null; away: number | null };
}

export function buildCrossReport(input: {
  ctx: MatchContext;
  home: TeamInput;
  away: TeamInput;
  rows: EloRow[];
  lineups: { home: string[][]; away: string[][] };
  absencesKnown: boolean;
}): CrossReport {
  const strengths = leagueStrengths(input.rows);
  const ref = referenceLevel(strengths);
  const h = clsi(input.home, strengths, ref), a = clsi(input.away, strengths, ref);
  const sq = { home: lineupStability(input.lineups.home), away: lineupStability(input.lineups.away) };
  const unc = uncertainty(h, a, input.ctx, {
    [`Elo ClubElo ${h.name}`]: !!input.home.elo,
    [`Elo ClubElo ${a.name}`]: !!input.away.elo,
    [`force du championnat de ${h.name}`]: !!h.league,
    [`force du championnat de ${a.name}`]: !!a.league,
    [`performances récentes de ${h.name}`]: (input.home.rates?.n ?? 0) >= 3,
    [`performances récentes de ${a.name}`]: (input.away.rates?.n ?? 0) >= 3,
    "compositions des derniers matchs": !!sq.home && !!sq.away,
    "absences vérifiées": input.absencesKnown,
  });
  const model = crossModel(h, a, input.ctx);
  const p1 = modelProbability(model, "1X2", "1")!, pX = modelProbability(model, "1X2", "X")!;
  const sameLeague = h.country !== null && h.country === a.country && h.level === a.level;
  const k = (c: Clsi) => (c.country && c.level ? `${c.country}-${c.level}` : "");
  return {
    ctx: input.ctx,
    home: h,
    away: a,
    gap: gapOf(h, a),
    unc,
    crossLeague: input.ctx.comp.type !== "LEAGUE" || !sameLeague,
    model,
    p: { home: p1, draw: pX, away: 1 - p1 - pX },
    qualify: input.ctx.knockout ? qualification(model, input.ctx.firstLegLead ?? 0).total : null,
    squad: sq,
    leagues: strengths.size,
    leagueRanks: { home: h.league ? leagueRank(strengths, k(h)) : null, away: a.league ? leagueRank(strengths, k(a)) : null },
  };
}

const pc = (x: number) => `${Math.round(x * 100)} %`;
const n2 = (x: number) => x.toFixed(2).replace(".", ",");
const signed = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(Math.round(x))}`;
const PAYS: Record<string, string> = { ENG: "Angleterre", FRA: "France", ITA: "Italie", ESP: "Espagne", GER: "Allemagne", POR: "Portugal", NED: "Pays-Bas", BEL: "Belgique", SCO: "Écosse", TUR: "Turquie", GRE: "Grèce", AUT: "Autriche", SUI: "Suisse", BRA: "Brésil" };
const pays = (c: string) => PAYS[c] ?? c;
const DIV = (l: number | null) => (l === 1 ? "1re division" : l ? `${l}e division` : "division inconnue");

/** Lignes du bloc « Comparaison inter-championnats » du dossier, lues par tous les consultants avant leur analyse. */
export function crossLines(r: CrossReport): string[] {
  const { ctx, home: h, away: a } = r;
  const out: string[] = [];
  const format = ctx.leg === 2
    ? `match retour${ctx.firstLegScore ? ` (aller : ${a.name} ${ctx.firstLegScore} ${h.name}, soit ${ctx.firstLegLead! > 0 ? `${h.name} +${ctx.firstLegLead}` : ctx.firstLegLead! < 0 ? `${a.name} +${-ctx.firstLegLead!}` : "égalité"} au cumul)` : ""}`
    : ctx.leg === 1 ? "match aller" : ctx.knockout ? "match unique" : null;
  out.push(
    `Compétition : ${ctx.comp.label}${ctx.stage === "FINAL" ? ", finale" : ctx.stage === "PLAYOFF" ? ", barrage" : ctx.stage === "KNOCKOUT" ? ", élimination directe" : ctx.stage === "LEAGUE_PHASE" ? ", phase de ligue" : ""}${format ? ` · ${format}` : ""}${ctx.knockout ? ` · égalité${ctx.leg === 2 ? " au cumul" : ""} après 90 minutes : prolongations puis tirs au but` : ""} · ${ctx.neutral ? "terrain neutre" : `à domicile pour ${h.name}`}`,
  );
  for (const [c, rank] of [[h, r.leagueRanks.home], [a, r.leagueRanks.away]] as const) {
    const lg = c.league ? `${pays(c.country!)}, ${DIV(c.level)} (force ${Math.round(c.league.mean)} ± ${Math.round(c.league.se)}${rank ? `, ${rank === 1 ? "1er" : `${rank}e`} des ${r.leagues} championnats connus` : ""})` : c.country ? `${pays(c.country)}, ${DIV(c.level)} (force du championnat inconnue)` : "championnat inconnu";
    const ad = c.attack !== null && c.defence !== null ? ` · attaque ${n2(c.attack)} et défense ${n2(c.defence)} buts par match face à un club européen moyen de 1re division` : "";
    out.push(`${c.name} : CLSI ${Math.round(c.value)} ± ${Math.round(c.sd)} (${c.source}) · ${lg}${ad}`);
  }
  const g = r.gap;
  const parts = [
    g.divisions === null ? "écart de division inconnu" : g.divisions === 0 ? "même niveau de division" : `${g.divisions} division${g.divisions > 1 ? "s" : ""} d'écart`,
    g.sameCountry === false ? "pays différents" : null,
    g.leagueGap !== null && Math.abs(g.leagueGap) >= 1 ? `écart de force des championnats ${signed(g.leagueGap)}` : null,
    `écart de force des clubs ${Math.abs(Math.round(g.strengthGap))} points en faveur de ${g.strengthGap >= 0 ? h.name : a.name}`,
  ].filter(Boolean);
  out.push(`Écart : ${parts.join(", ")} (aucune pénalité fixe de division : seule la force mesurée compte)`);
  out.push(
    `Modèle inter-championnats (90 min) : ${h.name} ${pc(r.p.home)} (intervalle à 80 % : ${pc(r.unc.low)} – ${pc(r.unc.high)}), nul ${pc(r.p.draw)}, ${a.name} ${pc(r.p.away)}${r.qualify !== null ? ` · qualification de ${h.name} ${pc(r.qualify)}` : ""}${r.crossLeague ? "" : " · même championnat : le marché et le modèle de la ligue restent la référence"}`,
  );
  const sq = (c: Clsi, s: { share: number; matches: number } | null) => (s ? `${c.name} garde ${pc(s.share)} de ses titulaires d'un match à l'autre (${s.matches} matchs)` : `${c.name} : compositions passées inconnues`);
  out.push(`Effectifs : ${sq(h, r.squad.home)} ; ${sq(a, r.squad.away)} ; valeur marchande, profondeur du banc et internationaux : aucune source, ne rien supposer`);
  out.push(
    `Incertitude : confiance ${r.unc.confidence} · ${r.unc.games} matchs récents en base · ${Math.round(r.unc.coverage * 8)} indicateurs sur 8${r.unc.missing.length ? ` (manque : ${r.unc.missing.join(", ")})` : ""}${r.unc.confidence === "insuffisante" ? " · données insuffisantes : pronostic à confiance faible" : ""}`,
  );
  for (const a2 of ctx.assumptions) out.push(`Hypothèse : ${a2}`);
  return out;
}

/**
 * Confiance publiée : celle des consultants, plafonnée par l'incertitude des données (« insuffisante » → faible,
 * « faible » → moyenne au plus). Le pronostic n'est pas bloqué : tous les matchs sont analysés, la confiance le dit.
 */
export function capConfidence<T extends "forte" | "moyenne" | "faible">(c: T, data: Confidence | null): "forte" | "moyenne" | "faible" {
  if (data === "insuffisante") return "faible";
  if (data === "faible" && c === "forte") return "moyenne";
  return c;
}
