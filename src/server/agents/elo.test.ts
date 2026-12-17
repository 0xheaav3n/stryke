import { describe, expect, it } from "vitest";
import { blendModels, eloCountry, eloExpected, eloModel, eloText, findElo, parseClubElo } from "./elo";
import { modelProbability } from "./quant-engine";
import { parseFootballData, rollingElo, samples, score } from "./backtest";

const CSV = `Rank,Club,Country,Level,Elo,From,To
1,Man City,ENG,1,2010.5,2026-12-10,2026-12-17
5,Paris SG,FRA,1,1900.2,2026-12-10,2026-12-17
40,Lens,FRA,1,1750,2026-12-10,2026-12-17
None,Man United,ENG,1,1800,2026-12-10,2026-12-17
60,Torino,ITA,1,1650,2026-12-10,2026-12-17`;

describe("Elo ClubElo", () => {
  const rows = parseClubElo(CSV);
  it("lit le CSV", () => {
    expect(rows).toHaveLength(5);
    expect(rows[0]).toEqual({ club: "Man City", country: "ENG", level: 1, elo: 2010.5, rank: 1 });
    expect(rows[3]!.rank).toBeNull();
  });
  it("retrouve les équipes par leur nom, sans deviner", () => {
    expect(findElo(["Paris Saint-Germain FC", "PSG"], rows, "FRA")?.club).toBe("Paris SG");
    expect(findElo(["Manchester City FC"], rows, "ENG")?.club).toBe("Man City");
    expect(findElo(["Manchester United FC"], rows, "ENG")?.club).toBe("Man United");
    expect(findElo(["RC Lens"], rows, "FRA")?.club).toBe("Lens");
    expect(findElo(["Lens"], rows, "ITA")).toBeNull();
    expect(findElo(["Bologna"], rows, null)).toBeNull();
    expect(eloCountry("France")).toBe("FRA");
    expect(eloCountry("Italie")).toBe("ITA");
  });
  it("écrit la ligne du dossier", () => {
    const team = (name: string) => ({ name, shortName: name, aliases: null, country: null });
    const line = eloText({ homeTeam: team("RC Lens"), awayTeam: team("Paris Saint-Germain FC"), competition: { country: "France" } }, rows)!;
    expect(line).toBe(`Indice Elo (ClubElo) : RC Lens 1750 (40e club européen), Paris Saint-Germain FC 1900 (5e club européen) ; avec l'avantage du terrain, RC Lens attendu à ${Math.round(eloExpected(1750, 1900.2) * 100)} % (victoire plus moitié des nuls)`);
    expect(eloText({ homeTeam: team("Lens"), awayTeam: team("Inconnu FC"), competition: { country: "France" } }, rows)).toBeNull();
    expect(eloText({ homeTeam: team("Lens"), awayTeam: team("Paris SG"), competition: { country: "France" } }, [])).toBeNull();
  });
  it("tire un modèle de scores cohérent avec l'écart Elo", () => {
    const base = { home: 1.5, away: 1.2 };
    const m = eloModel(1900, 1700, base);
    const p1 = modelProbability(m, "1X2", "1")!, pX = modelProbability(m, "1X2", "X")!;
    expect(p1 + pX / 2).toBeCloseTo(eloExpected(1900, 1700), 3);
    expect(m.lambdaHome + m.lambdaAway).toBeCloseTo(2.7, 5);
    const even = eloModel(1700, 1700, base, 0);
    expect(modelProbability(even, "1X2", "1")).toBeCloseTo(modelProbability(even, "1X2", "2")!, 3);
    const mix = blendModels(m, even, 0.5);
    expect(modelProbability(mix, "1X2", "1")).toBeCloseTo((p1 + modelProbability(even, "1X2", "1")!) / 2, 6);
  });
});

describe("banc d'essai", () => {
  const head = "Div,Date,Time,HomeTeam,AwayTeam,FTHG,FTAG,FTR,AvgH,AvgD,AvgA,Avg>2.5,Avg<2.5,AvgCH,AvgCD,AvgCA";
  it("lit un CSV football-data.co.uk", () => {
    const xs = parseFootballData(`${head}\nF1,16/08/2026,20:00,Lens,Paris SG,1,2,A,4.5,3.8,1.75,1.8,2.0,4.6,3.9,1.72\nF1,17/08/26,20:00,Nice,Lille,,,,2.4,3.2,3.0,,,,,`);
    expect(xs).toHaveLength(1);
    expect(xs[0]).toMatchObject({ home: "Lens", away: "Paris SG", hg: 1, ag: 2, odds: { h: 4.5, over: 1.8 }, closing: { a: 1.72 } });
    expect(xs[0]!.date.toISOString().slice(0, 10)).toBe("2026-08-16");
  });
  it("n'utilise que le passé et mesure la perte", () => {
    const teams = ["A", "B", "C", "D"];
    const lines: string[] = [];
    let d = 1;
    for (let r = 0; r < 12; r++)
      for (let i = 0; i < 4; i += 2) {
        const [h, a] = r % 2 ? [teams[i + 1], teams[i]] : [teams[(i + r) % 4], teams[(i + r + 1) % 4]];
        lines.push(`X,${String((d % 28) + 1).padStart(2, "0")}/${String(8 + Math.floor(d / 28)).padStart(2, "0")}/2026,15:00,${h},${a},${r % 3},${(r + i) % 2},H,2.1,3.3,3.5,1.9,1.9,,,`);
        d += 3;
      }
    const ms = parseFootballData(`${head}\n${lines.join("\n")}`);
    const xs = samples(ms, () => null, { warmupDays: 20 });
    expect(xs.length).toBeGreaterThan(0);
    expect(xs.length).toBeLessThan(ms.length);
    const r = score(xs, { market: 1, elo: 0, hfa: 65 });
    expect(r.logloss1x2).toBeGreaterThan(0);
    expect(r.n).toBe(xs.length);
    const elo = rollingElo(ms);
    const last = ms[ms.length - 1]!;
    expect(elo.get(ms[0]!)).toEqual([1500, 1500]);
    expect(elo.get(last)!.length).toBe(2);
    const withElo = samples(ms, (m) => elo.get(m) ?? null, { warmupDays: 20 });
    expect(withElo.every((s) => s.eloH !== null)).toBe(true);
  });
});
