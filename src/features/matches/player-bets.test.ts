import { describe, expect, it } from "vitest";
import { playerBets } from "./player-bets";

const P = (playerRef: string, score: number, scorerOdds: number | null) => ({ playerRef, name: playerRef, score, scorerOdds });

describe("paris joueurs du Lab", () => {
  it("garde les buteurs dont la cote paie plus que la chance, les meilleurs d'abord", () => {
    const r = playerBets({ home: [P("a", 0.34, 3.4), P("b", 0.4, 2.2)], away: [P("c", 0.25, 4.5)] });
    expect(r.map((x) => x.playerRef)).toEqual(["a", "c"]);
    expect(r[1]!.side).toBe("away");
    expect(r[0]!.value).toBeCloseTo(0.156, 3);
  });
  it("sans cote : le joueur le plus susceptible de marquer, avec sa cote juste", () => {
    const r = playerBets({ home: [P("a", 0.42, null), P("b", 0.31, null)], away: [] });
    expect(r).toHaveLength(1);
    expect(r[0]!.fair).toBeCloseTo(2.38, 2);
    expect(r[0]!.odds).toBeNull();
  });
  it("rien de sûr : aucun pari", () => {
    expect(playerBets({ home: [P("a", 0.15, 9), P("b", 0.25, null)], away: [P("c", 0.4, 2.3)] })).toEqual([]);
  });
});
