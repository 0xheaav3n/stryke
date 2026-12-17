/**
 * Banc d'essai des probabilités du Lab (à lancer à la main, jamais en production) :
 *   npx tsx scripts/backtest.ts <dossier de cache> [saisons] [ligues]
 *   ex. npx tsx scripts/backtest.ts /tmp/bt 2425,2526,2627 E0,F1,I1,SP1,D1,P1,N1
 * Télécharge les résultats et cotes de football-data.co.uk (mis en cache). L'Elo est recalculé sur ces résultats
 * (ClubElo n'est joignable qu'en http simple, pas depuis tous les postes) ; la première saison sert de rodage.
 * Compare le marché, le modèle de buts, l'Elo et leurs mélanges (perte logarithmique).
 */
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseFootballData, rollingElo, samples, score, sourceLoss, type Sample, type Weights } from "../src/server/agents/backtest";

const [dir = "/tmp/backtest", seasonsArg = "2223,2324,2425,2526,2627", leaguesArg = "E0,F1,I1,SP1,D1,P1,N1"] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });

async function cached(file: string, url: string) {
  const f = path.join(dir, file);
  if (existsSync(f)) return readFileSync(f, "utf8");
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (res.status === 404) return "";
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      writeFileSync(f, text);
      await new Promise((r) => setTimeout(r, 250));
      return text;
    } catch (e) {
      if (i === 2) throw new Error(`${url} : ${e instanceof Error ? e.message : e}`);
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
  return "";
}


async function main() {
  const seasons = seasonsArg.split(",");
  const leagues = leaguesArg.split(",");
  const all: { league: string; xs: Sample[] }[] = [];
  for (const league of leagues) {
    const matches = (
      await Promise.all(seasons.map((s) => cached(`fd-${s}-${league}.csv`, `https://football-data.co.uk/mmz4281/${s}/${league}.csv`)))
    ).flatMap((csv) => (csv ? parseFootballData(csv) : []));
    const elo = rollingElo(matches);
    const firstSeasonEnd = Math.min(...matches.map((m) => m.date.getTime())) + 330 * 86400_000;
    const xs = samples(matches, (m) => elo.get(m) ?? null).filter((x) => x.date.getTime() > firstSeasonEnd);
    all.push({ league, xs });
    const withElo = xs.filter((s) => s.eloH !== null && s.eloA !== null).length;
    console.log(`${league} : ${matches.length} matchs, ${xs.length} évalués, Elo trouvé pour ${withElo}, modèle de buts pour ${xs.filter((s) => s.goals).length}`);
  }
  const xs = all.flatMap((a) => a.xs);
  const fmt = (x: number) => x.toFixed(4);
  console.log(`\nTotal : ${xs.length} matchs évalués`);
  console.log(`Marché d'avant-match seul : ${fmt(sourceLoss(xs, (s) => s.market).logloss)}`);
  const cl = sourceLoss(xs, (s) => s.closing);
  console.log(`Marché de clôture (référence) : ${fmt(cl.logloss)} sur ${cl.n}`);

  const base: Weights = { market: 0.75, elo: 0, hfa: 65 };
  const show = (label: string, w: Weights) => {
    const r = score(xs, w);
    console.log(`${label.padEnd(44)} 1X2 ${fmt(r.logloss1x2)} · Brier ${fmt(r.brier1x2)} · +/-2,5 ${fmt(r.loglossOU)}`);
    return r;
  };
  show("Actuel (75 % marché, modèle de buts)", base);
  show("Modèle de buts seul", { ...base, market: 0 });
  for (const hfa of [40, 55, 65, 80, 95]) show(`Elo seul (terrain ${hfa})`, { market: 0, elo: 1, hfa });

  let best = { w: base, l: Infinity };
  for (const hfa of [40, 55, 65, 80, 95])
    for (let e = 0; e <= 1.0001; e += 0.1)
      for (let m = 0.5; m <= 1.0001; m += 0.05) {
        const w = { market: Math.round(m * 100) / 100, elo: Math.round(e * 10) / 10, hfa };
        const r = score(xs, w);
        const l = r.logloss1x2 + r.loglossOU;
        if (l < best.l) best = { w, l };
      }
  show(`Meilleur : marché ${best.w.market}, Elo ${best.w.elo}, terrain ${best.w.hfa}`, best.w);
  for (const { league, xs: lx } of all) {
    const a = score(lx, base), b = score(lx, best.w);
    console.log(`  ${league} : actuel ${fmt(a.logloss1x2)} → ${fmt(b.logloss1x2)} (1X2), ${fmt(a.loglossOU)} → ${fmt(b.loglossOU)} (+/-2,5)`);
  }
  // validation : réglage sur la première moitié, mesure sur la seconde
  const cut = [...xs].sort((a, b) => a.date.getTime() - b.date.getTime())[Math.floor(xs.length / 2)]!.date.getTime();
  const train = xs.filter((s) => s.date.getTime() < cut), test = xs.filter((s) => s.date.getTime() >= cut);
  let bt = { w: base, l: Infinity };
  for (const hfa of [40, 55, 65, 80, 95])
    for (let e = 0; e <= 1.0001; e += 0.1)
      for (let m = 0.5; m <= 1.0001; m += 0.05) {
        const w = { market: Math.round(m * 100) / 100, elo: Math.round(e * 10) / 10, hfa };
        const r = score(train, w);
        if (r.logloss1x2 + r.loglossOU < bt.l) bt = { w, l: r.logloss1x2 + r.loglossOU };
      }
  const ta = score(test, base), tb = score(test, bt.w), tm = sourceLoss(test, (s) => s.market);
  console.log(`\nValidation (réglé sur ${train.length} matchs, mesuré sur ${test.length} autres) : poids ${JSON.stringify(bt.w)}`);
  console.log(`  marché seul ${fmt(tm.logloss)} · actuel ${fmt(ta.logloss1x2)} · réglé ${fmt(tb.logloss1x2)} (1X2) ; +/-2,5 actuel ${fmt(ta.loglossOU)} → ${fmt(tb.loglossOU)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
