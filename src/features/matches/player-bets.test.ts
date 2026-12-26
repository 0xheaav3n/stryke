import { describe, expect, it } from "vitest";
import { adjustedScore, playerBets } from "./player-bets";

const P = (playerRef: string, score: number, scorerOdds: number | null, marketScore: number | null = null, startRate = 0.9) => ({ playerRef, name: playerRef, score, scorerOdds, marketScore, startRate });

describe("paris buteur du Lab", () => {
  it("moitié modèle, moitié bookmakers, plafonné à 35 %", () => {
    expect(adjustedScore(0.43, 0.25).p).toBeCloseTo(0.34, 6);
    expect(adjustedScore(0.6, 0.3)).toEqual({ p: 0.35, capped: true });
    expect(adjustedScore(0.3, null)).toEqual({ p: 0.3, capped: false });
  });
  it("garde les titulaires probables dont la cote paie plus que le risque ajusté, les meilleurs d'abord", () => {
    const r = playerBets({ home: [P("a", 0.43, 3.4, 0.25), P("b", 0.4, 2.2, 0.4)], away: [P("c", 0.3, 4.5, 0.2)] });
    expect(r.map((x) => x.playerRef)).toEqual(["a", "c"]);
    expect(r[0]!.value).toBeCloseTo(0.34 * 3.4 - 1, 6);
    expect(r[0]!.raw).toBe(0.43);
  });
  it("sans cote réelle ou remplaçant : rien", () => {
    expect(playerBets({ home: [P("a", 0.42, null)], away: [P("c", 0.4, 4, 0.3, 0.5)] })).toEqual([]);
  });
});
