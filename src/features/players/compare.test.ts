import { describe, expect, it } from "vitest";
import { compareRows } from "./compare";
import { propRates, totals, type StatLine } from "./logic";

const L = (goals: number, shots: number, yellow = 0): StatLine => ({ starter: true, goals, assists: 0, shots, shotsOnTarget: Math.min(shots, goals + 1), foulsCommitted: 0, foulsSuffered: 1, yellow, red: 0 });
const side = (lines: StatLine[], nextScore: number | null) => ({ season: totals(lines), props: propRates(lines), nextScore });

describe("comparer deux joueurs", () => {
  it("le meilleur de chaque ligne, moins de cartons = mieux, égalité sans gagnant", () => {
    const a = side([L(1, 3), L(0, 2), L(2, 4, 1)], 0.38);
    const b = side([L(0, 1), L(1, 2), L(0, 1)], 0.43);
    const r = Object.fromEntries(compareRows(a, b).map((x) => [x.label, x]));
    expect(r["Buts"]).toMatchObject({ a: "3", b: "1", better: "a" });
    expect(r["Matchs joués"]!.better).toBeNull();
    expect(r["Cartons"]!.better).toBe("b");
    expect(r["A marqué (10 derniers)"]).toMatchObject({ a: "2/3", b: "1/3", better: "a" });
    expect(r["Buteur au prochain match"]).toMatchObject({ a: "38 %", b: "43 %", better: "b" });
    expect(r["Fautes subies par match"]!.better).toBeNull();
  });
});
