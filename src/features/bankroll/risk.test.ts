import { describe, expect, it } from "vitest";
import { exposures, fairWinProb, mulberry32, simulate, type RiskBet } from "./risk";

const bet = (o: Partial<RiskBet>): RiskBet => ({ status: "PENDING", stake: 2, odds: 2, matchLabel: "A – B", legs: [], ...o });

describe("exposures", () => {
  it("repère un match présent dans deux tickets en attente", () => {
    const list = exposures([
      bet({ matchLabel: "Combiné", legs: [{ matchLabel: "Lyon – Metz" }, { matchLabel: "Brest – Lens" }] }),
      bet({ matchLabel: "Combiné", stake: 3, freebet: true, legs: [{ matchLabel: "lyon - metz" }, { matchLabel: "Nice – Lille" }] }),
      bet({ matchLabel: "Brest – Lens", status: "WON" }),
    ]);
    expect(list).toEqual([{ match: "Lyon – Metz", tickets: 2, stake: 2 }]);
  });

  it("ignore les sélections déjà réglées et les paris DEMO", () => {
    const list = exposures([
      bet({ legs: [{ matchLabel: "Lyon – Metz", status: "WON" }, { matchLabel: "Nice – Lille" }] }),
      bet({ legs: [{ matchLabel: "Lyon – Metz" }] }),
      bet({ isDemo: true, legs: [{ matchLabel: "Nice – Lille" }] }),
    ]);
    expect(list).toEqual([]);
  });
});

describe("simulate", () => {
  const history = Array.from({ length: 10 }, (_, i) => bet({ status: i % 2 ? "WON" : "LOST", stake: 1, odds: 2 }));

  it("chance sans avance : la marge de chaque sélection est retirée", () => {
    expect(fairWinProb(2, 1)).toBeCloseTo(1 / 2.1);
    expect(fairWinProb(8, 3)).toBeCloseTo(1 / (8 * 1.05 ** 3));
  });

  it("refuse un profil trop court et exclut les freebets", () => {
    expect(simulate(history.slice(0, 4), 100)).toBeNull();
    expect(simulate([...history.slice(0, 4), bet({ status: "WON", freebet: true })], 100)).toBeNull();
  });

  it("est reproductible et cohérent", () => {
    const a = simulate(history, 100, { runs: 500 })!;
    const b = simulate(history, 100, { runs: 500 })!;
    expect(a).toEqual(b);
    expect(a.sample).toBe(10);
    expect(a.stakeShare).toBeCloseTo(0.01);
    expect(a.expectedYield).toBeCloseTo(2 / 2.1 - 1);
    expect(a.p10End).toBeLessThanOrEqual(a.medianEnd);
    expect(a.medianEnd).toBeLessThan(101);
    expect(a.p90Drawdown).toBeGreaterThanOrEqual(a.medianDrawdown);
    expect(a.halfLoss).toBe(0); // 30 mises de 1 € ne peuvent pas faire perdre 50 €
  });

  it("des mises trop grosses font souvent fondre le capital", () => {
    const big = Array.from({ length: 10 }, () => bet({ status: "LOST", stake: 4, odds: 2.5 }));
    const s = simulate(big, 10, { runs: 1000 })!;
    expect(s.stakeShare).toBeCloseTo(0.4);
    expect(s.halfLoss).toBeGreaterThan(0.5);
  });

  it("générateur reproductible", () => {
    const r1 = mulberry32(1);
    const r2 = mulberry32(1);
    expect([r1(), r1()]).toEqual([r2(), r2()]);
  });
});
