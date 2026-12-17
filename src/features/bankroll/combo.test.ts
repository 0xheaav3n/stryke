import { describe, expect, it } from "vitest";
import { impliedProbability, resolveLegs, totalOdds } from "./combo";
import { betProfit } from "./calc";

describe("combinés", () => {
  it("cote totale = produit des cotes", () => expect(totalOdds([{ odds: 1.5 }, { odds: 2 }, { odds: 1.8 }])).toBe(5.4));
  it("une sélection perdue fait perdre le combiné", () =>
    expect(resolveLegs([{ odds: 2, status: "WON" }, { odds: 2, status: "LOST" }, { odds: 2, status: "PENDING" }]).status).toBe("LOST"));
  it("reste en attente tant qu'une sélection est en attente", () =>
    expect(resolveLegs([{ odds: 2, status: "WON" }, { odds: 2, status: "PENDING" }]).status).toBe("PENDING"));
  it("une sélection remboursée compte pour 1", () => {
    const r = resolveLegs([{ odds: 2, status: "WON" }, { odds: 3, status: "VOID" }, { odds: 1.5, status: "WON" }]);
    expect(r).toEqual({ status: "WON", effectiveOdds: 3 });
    expect(betProfit({ status: "WON", odds: 9, settledOdds: r.effectiveOdds, stake: 10 })).toBe(20);
  });
  it("tout remboursé = combiné remboursé", () =>
    expect(resolveLegs([{ odds: 2, status: "VOID" }, { odds: 3, status: "VOID" }]).status).toBe("VOID"));
  it("la marge se cumule : probabilité implicite d'un triple", () =>
    expect(impliedProbability([{ odds: 2 }, { odds: 2 }, { odds: 2 }])).toBeCloseTo(0.125));
});

import { settleByScore } from "./combo";

describe("settleByScore", () => {
  it("règle le 1X2", () => {
    expect(settleByScore("1X2", "1", 2, 1)).toBe("WON");
    expect(settleByScore("1X2", "X", 2, 1)).toBe("LOST");
    expect(settleByScore("1X2", "X", 0, 0)).toBe("WON");
  });
  it("règle Plus/Moins et ignore les lignes entières", () => {
    expect(settleByScore("Plus/Moins 2,5", "Plus de 2,5", 2, 1)).toBe("WON");
    expect(settleByScore("Plus/Moins 2,5", "Moins de 2,5", 2, 1)).toBe("LOST");
    expect(settleByScore("Plus/Moins 3", "Plus de 3", 2, 1)).toBeNull();
  });
  it("règle double chance et BTTS ; laisse les autres marchés", () => {
    expect(settleByScore("Double chance", "X2", 1, 1)).toBe("WON");
    expect(settleByScore("Les deux équipes marquent", "Oui", 1, 0)).toBe("LOST");
    expect(settleByScore("Score exact", "2-1", 2, 1)).toBe("WON");
    expect(settleByScore("Corners", "Plus de 9,5", 2, 1)).toBeNull();
  });
});
