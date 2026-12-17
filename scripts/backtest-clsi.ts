/**
 * Banc d'essai du CLSI (Cross-League Strength Index), temporel et hors échantillon :
 *   npx tsx scripts/backtest-clsi.ts <dossier de cache de scripts/backtest.ts>
 * Le poids des performances est réglé sur la première moitié des matchs (dans le temps) et mesuré sur la seconde,
 * puis la qualité est détaillée par championnat, par division, par écart de force et par niveau d'incertitude.
 * Limite : football-data.co.uk ne contient que des matchs de championnat ; les coupes et l'Europe (écarts de division,
 * types de compétition) ne peuvent pas être validées ici.
 */
import { readFileSync, readdirSync } from "node:fs";
import { parseFootballData, rollingElo, samples, type HistMatch, type Sample } from "../src/server/agents/backtest";
import { eloFromGoalRatio } from "../src/server/agents/cross-league";
import { eloModel } from "../src/server/agents/elo";
import { modelProbability } from "../src/server/agents/quant-engine";

const dir = process.argv[2] ?? "/tmp/backtest";
const LEAGUES: Record<string, string> = { E0: "Premier League", F1: "Ligue 1", I1: "Serie A", SP1: "Liga", D1: "Bundesliga", P1: "Portugal", N1: "Pays-Bas", E1: "Championship", F2: "Ligue 2", D2: "2. Bundesliga", I2: "Serie B", SP2: "Segunda" };
const DIV2 = new Set(["E1", "F2", "D2", "I2", "SP2"]);

type X = Sample & { league: string; mean: number; gp: number };
const all: X[] = [];
for (const league of Object.keys(LEAGUES)) {
  const ms: HistMatch[] = readdirSync(dir).filter((f) => f.startsWith("fd-") && f.endsWith(`-${league}.csv`)).flatMap((f) => parseFootballData(readFileSync(`${dir}/${f}`, "utf8")));
  if (!ms.length) continue;
  const elo = rollingElo(ms);
  // force de la ligue au moment du match : moyenne des Elo de ses clubs actifs sur un an
  const sorted = [...ms].sort((a, b) => a.date.getTime() - b.date.getTime());
  const last = new Map<string, { elo: number; at: number }>();
  const meanAt = new Map<HistMatch, number>();
  for (const m of sorted) {
    const live = [...last.values()].filter((v) => m.date.getTime() - v.at < 365 * 86400_000);
    meanAt.set(m, live.length ? live.reduce((a, v) => a + v.elo, 0) / live.length : 1500);
    const [h, a] = elo.get(m)!;
    last.set(m.home, { elo: h, at: m.date.getTime() });
    last.set(m.away, { elo: a, at: m.date.getTime() });
  }
  const cut = sorted[0]!.date.getTime() + 330 * 86400_000;
  const xs = samples(ms, (m) => elo.get(m) ?? null).filter((x) => x.date.getTime() > cut);
  for (const x of xs) all.push({ ...x, league, mean: meanAt.get(x.src)!, gp: Math.min(x.ratesH.n, x.ratesA.n) });
}

const clsiOf = (elo: number, mean: number, r: { attack: number; defense: number; n: number }, w: number) => {
  if (r.n < 3 || w === 0) return elo;
  const perf = eloFromGoalRatio(r.attack / r.defense) * Math.min(1, r.n / 10);
  return (1 - w) * elo + w * (mean + perf);
};
const memo = new WeakMap<X, Map<number, number[]>>();
function probs(x: X, w: number) {
  let c = memo.get(x);
  if (!c) memo.set(x, (c = new Map()));
  let p = c.get(w);
  if (!p) {
    const m = eloModel(clsiOf(x.eloH!, x.mean, x.ratesH, w), clsiOf(x.eloA!, x.mean, x.ratesA, w), x.base, 50);
    p = ["1", "X", "2"].map((s) => modelProbability(m, "1X2", s)!);
    c.set(w, p);
  }
  return p;
}
const loss = (xs: X[], f: (x: X) => number[]) => xs.reduce((a, x) => a - Math.log(Math.max(1e-6, f(x)[x.outcome]!)), 0) / xs.length;
const fmt = (v: number) => v.toFixed(4);

const sorted = [...all].sort((a, b) => a.date.getTime() - b.date.getTime());
const train = sorted.slice(0, sorted.length / 2), test = sorted.slice(sorted.length / 2);
const W = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.7, 1];
console.log(`${all.length} matchs (${train.length} pour régler, ${test.length} pour mesurer)`);
const tr = W.map((w) => ({ w, l: loss(train, (x) => probs(x, w)) }));
console.log("Réglage (1re moitié) :", tr.map((t) => `w=${t.w} ${fmt(t.l)}`).join(" · "));
const best = tr.reduce((a, b) => (b.l < a.l ? b : a)).w;
console.log(`Poids retenu : ${best}`);
console.log(`Mesure hors échantillon (2de moitié) : Elo seul ${fmt(loss(test, (x) => probs(x, 0)))} · CLSI ${fmt(loss(test, (x) => probs(x, best)))} · marché ${fmt(loss(test, (x) => x.market))}`);

const seg = (label: string, key: (x: X) => string) => {
  console.log(`\nPar ${label} (2de moitié) :`);
  const groups = new Map<string, X[]>();
  for (const x of test) groups.set(key(x), [...(groups.get(key(x)) ?? []), x]);
  for (const [k, xs] of [...groups].sort()) console.log(`  ${k.padEnd(22)} ${String(xs.length).padStart(5)} matchs · Elo ${fmt(loss(xs, (x) => probs(x, 0)))} · CLSI ${fmt(loss(xs, (x) => probs(x, best)))} · marché ${fmt(loss(xs, (x) => x.market))}`);
};
seg("championnat", (x) => LEAGUES[x.league]!);
seg("division", (x) => (DIV2.has(x.league) ? "2e division" : "1re division"));
seg("écart de force CLSI", (x) => { const g = Math.abs(x.eloH! - x.eloA!); return g < 50 ? "a. < 50" : g < 100 ? "b. 50-100" : g < 200 ? "c. 100-200" : "d. ≥ 200"; });
seg("incertitude (matchs en base)", (x) => (x.gp < 6 ? "a. < 6 matchs" : x.gp < 12 ? "b. 6-11 matchs" : "c. ≥ 12 matchs"));
