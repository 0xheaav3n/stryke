import { devig as shinDevig, leagueBase, scoreModel, teamRates, modelProbability, type PastMatch, type ScoreModel, type TeamRates } from "./quant-engine";
import { eloModel } from "./elo";

/*
 * Banc d'essai des probabilités du Lab sur des matchs passés (football-data.co.uk : résultats et cotes moyennes).
 * Chaque match est évalué avec ce qui était connu la veille seulement (matchs précédents, Elo de la veille, cotes
 * d'avant-match), comme le ferait le Lab. Fonctions pures, testées ; le téléchargement est dans scripts/backtest.ts.
 */

export interface HistMatch {
  date: Date;
  home: string;
  away: string;
  hg: number;
  ag: number;
  /** cotes moyennes d'avant-match : 1, N, 2, plus et moins de 2,5 buts */
  odds: { h: number; d: number; a: number; over: number | null; under: number | null };
  /** cotes moyennes de clôture (référence : le marché le mieux informé) */
  closing: { h: number; d: number; a: number } | null;
}

function parseDate(s: string) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s.trim());
  if (!m) return null;
  const y = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return new Date(Date.UTC(y, Number(m[2]) - 1, Number(m[1]), 12));
}

/** Lecture d'un CSV football-data.co.uk (une ligue, une saison). Lignes sans score ou sans cotes ignorées. */
export function parseFootballData(csv: string): HistMatch[] {
  const lines = csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const head = lines.shift()?.split(",") ?? [];
  const at = (n: string) => head.indexOf(n);
  const num = (f: string[], ...names: string[]) => {
    for (const n of names) {
      const v = Number(f[at(n)]);
      if (at(n) >= 0 && Number.isFinite(v) && v > 1) return v;
    }
    return null;
  };
  return lines.flatMap((line) => {
    const f = line.split(",");
    const date = parseDate(f[at("Date")] ?? "");
    const hg = Number(f[at("FTHG")]), ag = Number(f[at("FTAG")]);
    const h = num(f, "AvgH", "BbAvH", "B365H"), d = num(f, "AvgD", "BbAvD", "B365D"), a = num(f, "AvgA", "BbAvA", "B365A");
    if (!date || !f[at("HomeTeam")] || f[at("FTHG")] === "" || !Number.isFinite(hg) || !Number.isFinite(ag) || !h || !d || !a) return [];
    const ch = num(f, "AvgCH"), cd = num(f, "AvgCD"), ca = num(f, "AvgCA");
    return [{
      date,
      home: f[at("HomeTeam")]!.trim(),
      away: f[at("AwayTeam")]!.trim(),
      hg,
      ag,
      odds: { h, d, a, over: num(f, "Avg>2.5", "BbAv>2.5", "B365>2.5"), under: num(f, "Avg<2.5", "BbAv<2.5", "B365<2.5") },
      closing: ch && cd && ca ? { h: ch, d: cd, a: ca } : null,
    }];
  });
}

const devig = (xs: number[]) => shinDevig(xs).probs;

/** Les probabilités de chaque source pour un match, et ce qui s'est passé. */
export interface Sample {
  /** match d'origine */
  src: HistMatch;
  date: Date;
  outcome: 0 | 1 | 2;
  over: boolean;
  market: number[];
  /** cotes moyennes 1, N, 2 (avant marge retirée) */
  odds: number[];
  marketOver: number | null;
  closing: number[] | null;
  goals: ScoreModel | null;
  /** forces en championnat des deux équipes (pour le CLSI) */
  ratesH: TeamRates;
  ratesA: TeamRates;
  eloH: number | null;
  eloA: number | null;
  base: { home: number; away: number };
}

/**
 * Prépare les échantillons d'une ligue : modèle de buts sur les matchs précédents (un an, bilan de la saison en a priori,
 * comme en production), Elo d'avant-match des deux équipes rendu par `eloPair` (null si inconnu).
 */
export function samples(matches: HistMatch[], eloPair: (m: HistMatch) => [number, number] | null, opts: { warmupDays?: number; seasonStart?: (d: Date) => Date } = {}): Sample[] {
  const sorted = [...matches].sort((a, b) => a.date.getTime() - b.date.getTime());
  if (!sorted.length) return [];
  const first = sorted[0]!.date.getTime();
  const warm = (opts.warmupDays ?? 60) * 86400_000;
  const seasonStart = opts.seasonStart ?? ((d: Date) => new Date(Date.UTC(d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1, 6, 1)));
  const past: PastMatch[] = [];
  const out: Sample[] = [];
  let day = -1;
  let pending: PastMatch[] = [];
  for (const m of sorted) {
    // les matchs du même jour ne se connaissent pas entre eux
    const d = Math.floor(m.date.getTime() / 86400_000);
    if (d !== day) {
      past.push(...pending);
      pending = [];
      day = d;
    }
    const pm: PastMatch = { date: m.date, homeId: m.home, awayId: m.away, homeGoals: m.hg, awayGoals: m.ag };
    pending.push(pm);
    if (m.date.getTime() - first < warm) continue;
    const yearAgo = m.date.getTime() - 365 * 86400_000;
    const recent = past.filter((p) => p.date.getTime() >= yearAgo);
    const base = leagueBase(recent);
    const start = seasonStart(m.date).getTime();
    const season = (team: string) => {
      const g = recent.filter((p) => p.date.getTime() >= start && (p.homeId === team || p.awayId === team));
      if (!g.length) return null;
      return {
        played: g.length,
        goalsFor: g.reduce((u, p) => u + (p.homeId === team ? p.homeGoals : p.awayGoals), 0),
        goalsAgainst: g.reduce((u, p) => u + (p.homeId === team ? p.awayGoals : p.homeGoals), 0),
      };
    };
    // en production, les 20 derniers matchs de chaque équipe
    const hr = teamRates(m.home, recent.filter((p) => p.homeId === m.home || p.awayId === m.home).slice(-20), base, m.date, season(m.home));
    const ar = teamRates(m.away, recent.filter((p) => p.homeId === m.away || p.awayId === m.away).slice(-20), base, m.date, season(m.away));
    const elo = eloPair(m);
    out.push({
      src: m,
      date: m.date,
      outcome: m.hg > m.ag ? 0 : m.hg === m.ag ? 1 : 2,
      over: m.hg + m.ag > 2.5,
      market: devig([m.odds.h, m.odds.d, m.odds.a]),
      odds: [m.odds.h, m.odds.d, m.odds.a],
      marketOver: m.odds.over && m.odds.under ? devig([m.odds.over, m.odds.under])[0]! : null,
      closing: m.closing ? devig([m.closing.h, m.closing.d, m.closing.a]) : null,
      goals: hr.n >= 3 && ar.n >= 3 ? scoreModel(hr, ar, base) : null,
      ratesH: hr,
      ratesA: ar,
      eloH: elo?.[0] ?? null,
      eloA: elo?.[1] ?? null,
      base: { home: base.home, away: base.away },
    });
  }
  return out;
}

const r1x2 = (m: ScoreModel) => ["1", "X", "2"].map((s) => modelProbability(m, "1X2", s)!);
const LOG_FLOOR = 1e-6;

/**
 * Elo calculé sur les résultats (même principe que ClubElo) : chaque équipe part de 1500 (1450 pour une équipe
 * apparue après la première saison, souvent promue), K = 20, bonus selon l'écart de buts.
 * Rend l'Elo de chaque équipe AVANT chaque match, pour le banc d'essai.
 */
export function rollingElo(matches: HistMatch[], k = 20, hfa = 65): Map<HistMatch, [number, number]> {
  const sorted = [...matches].sort((a, b) => a.date.getTime() - b.date.getTime());
  const r = new Map<string, number>();
  const first = sorted[0]?.date.getTime() ?? 0;
  const out = new Map<HistMatch, [number, number]>();
  for (const m of sorted) {
    const start = m.date.getTime() - first > 300 * 86400_000 ? 1450 : 1500;
    const rh = r.get(m.home) ?? start, ra = r.get(m.away) ?? start;
    out.set(m, [rh, ra]);
    const e = 1 / (1 + Math.pow(10, -(rh - ra + hfa) / 400));
    const res = m.hg > m.ag ? 1 : m.hg === m.ag ? 0.5 : 0;
    const gd = Math.abs(m.hg - m.ag);
    const g = gd <= 1 ? 1 : gd === 2 ? 1.5 : (11 + gd) / 8;
    const d = k * g * (res - e);
    r.set(m.home, rh + d);
    r.set(m.away, ra - d);
  }
  return out;
}

export interface Weights {
  /** poids du marché dans la probabilité retenue */
  market: number;
  /** part de l'Elo dans le modèle (le reste : modèle de buts) */
  elo: number;
  /** avantage du terrain en points Elo */
  hfa: number;
}

type Probs = { p: number[]; over: number };
const ofModel = (m: ScoreModel): Probs => ({ p: r1x2(m), over: modelProbability(m, "Plus/Moins 2,5", "Plus de 2,5")! });
/** Calculs par match mis en cache : le mélange de deux modèles de scores est linéaire, ses probabilités aussi. */
const memo = new WeakMap<Sample, { goals: Probs | null; elo: Map<number, Probs | null> }>();
function parts(s: Sample, hfa: number) {
  let c = memo.get(s);
  if (!c) memo.set(s, (c = { goals: s.goals ? ofModel(s.goals) : null, elo: new Map() }));
  if (!c.elo.has(hfa)) c.elo.set(hfa, s.eloH !== null && s.eloA !== null ? ofModel(eloModel(s.eloH, s.eloA, s.base, hfa)) : null);
  return { goals: c.goals, elo: c.elo.get(hfa)! };
}

/**
 * Probabilités 1X2 et plus de 2,5 retenues pour un échantillon avec ces poids : même calcul qu'en production
 * (modèle = mélange modèle de buts / Elo, puis mélange avec le marché). Sans modèle : le marché seul.
 */
export function predict(s: Sample, w: Weights): { p: number[]; over: number | null } {
  const { goals, elo } = parts(s, w.hfa);
  const we = elo && w.elo > 0 ? (goals ? w.elo : 1) : 0;
  const model = goals && we < 1
    ? { p: goals.p.map((x, i) => (1 - we) * x + we * (elo?.p[i] ?? x)), over: (1 - we) * goals.over + we * (elo?.over ?? goals.over) }
    : we > 0 ? elo : null;
  if (!model) return { p: s.market, over: s.marketOver };
  const p = s.market.map((x, i) => w.market * x + (1 - w.market) * model.p[i]!);
  return { p, over: s.marketOver === null ? model.over : w.market * s.marketOver + (1 - w.market) * model.over };
}

/** Perte logarithmique moyenne (plus bas = mieux) sur le 1X2 et sur plus/moins 2,5. */
export function score(xs: Sample[], w: Weights) {
  let l1 = 0, n1 = 0, lo = 0, no = 0, brier = 0;
  for (const s of xs) {
    const { p, over } = predict(s, w);
    l1 -= Math.log(Math.max(LOG_FLOOR, p[s.outcome]!));
    brier += p.reduce((u, v, i) => u + (v - (i === s.outcome ? 1 : 0)) ** 2, 0);
    n1++;
    if (over !== null) {
      lo -= Math.log(Math.max(LOG_FLOOR, s.over ? over : 1 - over));
      no++;
    }
  }
  return { logloss1x2: n1 ? l1 / n1 : NaN, brier1x2: n1 ? brier / n1 : NaN, loglossOU: no ? lo / no : NaN, n: n1 };
}

/** Perte logarithmique 1X2 d'une source seule (marché d'avant-match, clôture). */
export function sourceLoss(xs: Sample[], pick: (s: Sample) => number[] | null) {
  let l = 0, n = 0;
  for (const s of xs) {
    const p = pick(s);
    if (!p) continue;
    l -= Math.log(Math.max(LOG_FLOOR, p[s.outcome]!));
    n++;
  }
  return { logloss: n ? l / n : NaN, n };
}
