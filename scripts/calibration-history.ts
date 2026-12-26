/**
 * Calibrage du Lab sur l'historique (à lancer à la main, jamais en production) :
 *   npx tsx scripts/calibration-history.ts <dossier de cache> [saisons] [ligues]
 * Pour chaque match passé (football-data.co.uk), prend les probabilités que le Lab aurait annoncées la veille —
 * marché (marge retirée) et modèle de buts — pour le 1X2 et plus/moins 2,5, et compte combien sont passées par
 * tranche. Écrit src/server/agents/calibration-history.ts (comptes par tranche, sans aucune donnée personnelle).
 */
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseFootballData, predict, rollingElo, samples, type Sample } from "../src/server/agents/backtest";
import { addPairs, emptyBins, fitCurve, type Bins } from "../src/server/agents/calibration";

const [dir = "/tmp/backtest", seasonsArg = "2223,2324,2425,2526,2627", leaguesArg = "E0,E1,F1,F2,I1,I2,SP1,SP2,D1,D2,P1,N1,B1"] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });

async function cached(file: string, url: string) {
  const f = path.join(dir, file);
  if (existsSync(f)) return readFileSync(f, "utf8");
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (res.status === 404) return "";
  if (!res.ok) throw new Error(`${url} : HTTP ${res.status}`);
  const text = await res.text();
  writeFileSync(f, text);
  return text;
}

const pairsOf = (s: Sample, p: number[], over: number | null) => [
  ...p.map((x, i) => ({ p: x, hit: s.outcome === i })),
  ...(over === null ? [] : [{ p: over, hit: s.over }, { p: 1 - over, hit: !s.over }]),
];

async function main() {
  let market: Bins = emptyBins(), model: Bins = emptyBins();
  let n = 0;
  for (const league of leaguesArg.split(",")) {
    const matches = (await Promise.all(seasonsArg.split(",").map((s) => cached(`fd-${s}-${league}.csv`, `https://football-data.co.uk/mmz4281/${s}/${league}.csv`)))).flatMap((csv) => (csv ? parseFootballData(csv) : []));
    const elo = rollingElo(matches);
    const firstSeasonEnd = Math.min(...matches.map((m) => m.date.getTime())) + 330 * 86400_000;
    const xs = samples(matches, (m) => elo.get(m) ?? null).filter((x) => x.date.getTime() > firstSeasonEnd);
    for (const s of xs) {
      market = addPairs(market, pairsOf(s, s.market, s.marketOver));
      if (s.goals) {
        const m = predict(s, { market: 0, elo: 0, hfa: 65 });
        model = addPairs(model, pairsOf(s, m.p, m.over));
      }
    }
    n += xs.length;
    console.log(`${league} : ${xs.length} matchs`);
  }
  const round = (b: Bins) => b.map((x) => ({ n: x.n, sumP: Math.round(x.sumP * 100) / 100, hits: x.hits }));
  const show = (label: string, b: Bins) => {
    console.log(`\n${label}`);
    for (const c of fitCurve(b)) console.log(`  annoncé ${(c.said * 100).toFixed(1)} %  passé ${(c.seen * 100).toFixed(1)} %  corrigé ${(c.fixed * 100).toFixed(1)} %  (${c.n})`);
  };
  show("Marché (marge retirée)", market);
  show("Modèle de buts", model);
  const out = `// Généré par scripts/calibration-history.ts : ${n} matchs passés (football-data.co.uk, saisons ${seasonsArg}).
// Comptes par tranche de probabilité annoncée (1X2 et plus/moins 2,5) : nombre, somme des probabilités, pronos passés.
import type { Bins } from "./calibration";

export const HISTORY_MATCHES = ${n};
export const HISTORY_MARKET: Bins = ${JSON.stringify(round(market))};
export const HISTORY_MODEL: Bins = ${JSON.stringify(round(model))};
`;
  writeFileSync(path.join(process.cwd(), "src/server/agents/calibration-history.ts"), out);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
