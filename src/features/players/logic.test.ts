import { describe, expect, it } from "vitest";
import { mainPosition, propRates, rank, rankTotals, totals, type StatLine } from "./logic";

const L = (p: Partial<StatLine>): StatLine => ({ starter: true, goals: 0, assists: 0, shots: 0, shotsOnTarget: 0, foulsCommitted: 0, foulsSuffered: 0, yellow: 0, red: 0, ...p });

describe("stats des joueurs", () => {
  it("classe par total, départage au moins de matchs", () => {
    const r = rank(
      [
        { playerRef: "a", lines: [L({ goals: 2 }), L({}), L({})] },
        { playerRef: "b", lines: [L({ goals: 3 }), L({})] },
        { playerRef: "c", lines: [L({ goals: 3 }), L({}), L({})] },
        { playerRef: "d", lines: [L({ assists: 1 })] },
      ],
      "goals",
    );
    expect(r.map((x) => x.playerRef)).toEqual(["b", "c", "a"]);
    expect(r[0]!.perGame).toBe(1.5);
    expect(rank([{ playerRef: "d", lines: [L({ goals: 1, assists: 1 })] }], "ga")[0]!.value).toBe(2);
  });
  it("bilan, séries et poste", () => {
    const lines = [L({ goals: 1 }), L({ starter: false }), L({ goals: 1, shotsOnTarget: 2 }), L({ goals: 2, shotsOnTarget: 1, yellow: 1 })];
    const t = totals(lines);
    expect([t.played, t.started, t.goals, t.yellow]).toEqual([4, 3, 4, 1]);
    const goal = propRates(lines).find((p) => p.key === "goal")!;
    expect([goal.streak, goal.last5.hits, goal.last5.n]).toEqual([2, 3, 4]);
    expect(mainPosition(["SUB", "FW", "MF", "FW", null])).toBe("FW");
  });
  it("classement depuis les totaux de la base, comme depuis les lignes", () => {
    const players = [
      { playerRef: "a", lines: [L({ goals: 2, yellow: 1 }), L({}), L({ red: 1 })] },
      { playerRef: "b", lines: [L({ goals: 3 }), L({ yellow: 1 })] },
    ];
    for (const key of ["goals", "cards", "ga"] as const)
      expect(rankTotals(players.map((p) => ({ playerRef: p.playerRef, totals: totals(p.lines), played: p.lines.length })), key)).toEqual(rank(players, key));
  });
});
