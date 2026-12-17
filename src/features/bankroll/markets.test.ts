import { describe, expect, it } from "vitest";
import { familyOf, marketLabel, settleMarket } from "./markets";
import { legPick, settleByScore } from "./combo";

const L = "Lyon – Nice";
describe("catalogue : libellés", () => {
  it("met les noms des équipes et reste lisible", () => {
    expect(marketLabel(L, "Mi-temps", "1")).toBe("Lyon mène à la mi-temps");
    expect(marketLabel(L, "Mi-temps/Fin", "X/2")).toBe("Mi-temps nul / fin Nice");
    expect(marketLabel(L, "Écart", "1:3+")).toBe("Lyon gagne par 3 buts ou plus");
    expect(marketLabel(L, "Résultat + buts", "1|Plus de 2,5")).toBe("Lyon gagne et plus de 2,5 buts");
    expect(marketLabel(L, "Double chance + buts", "X2|Moins de 3,5")).toBe("Nice ou nul et moins de 3,5 buts");
    expect(marketLabel(L, "Buts domicile", "Plus de 1,5")).toBe("Lyon : plus de 1,5 buts");
    expect(legPick(L, "Buts 1re mi-temps", "Plus de 0,5")).toBe("Plus de 0,5 buts en 1re mi-temps");
    expect(legPick(L, "Plus/Moins 2,5", "Plus de 2,5")).toBe("Plus de 2,5 buts");
    expect(marketLabel(L, "1X2", "1")).toBeNull();
    expect(familyOf("Gagne sans encaisser")).toBe("Buts des équipes");
  });
});

describe("catalogue : règlement", () => {
  const ft = { h: 3, a: 1 }, ht = { h: 1, a: 1 };
  it("règle avec le score final et la mi-temps", () => {
    expect(settleMarket("Mi-temps", "X", ft, ht)).toBe("WON");
    expect(settleMarket("2e mi-temps", "1", ft, ht)).toBe("WON");
    expect(settleMarket("Mi-temps/Fin", "X/1", ft, ht)).toBe("WON");
    expect(settleMarket("Mi-temps la plus prolifique", "2", ft, ht)).toBe("LOST"); // 2 buts puis 2 buts
    expect(settleMarket("Marque dans les deux mi-temps", "1", ft, ht)).toBe("WON");
    expect(settleMarket("Écart", "1:2", ft)).toBe("WON");
    expect(settleMarket("Résultat + buts", "1|Plus de 3,5", ft)).toBe("WON");
    expect(settleMarket("Double chance + buts", "X2|Moins de 2,5", ft)).toBe("LOST");
    expect(settleMarket("Résultat + les deux marquent", "1|Oui", ft)).toBe("WON");
    expect(settleMarket("Gagne sans encaisser", "1", ft)).toBe("LOST");
    expect(settleMarket("Tranche de buts", "4-5", ft)).toBe("WON");
    expect(settleMarket("Nombre de buts", "5+", ft)).toBe("LOST");
    expect(settleMarket("Score exact", "3-1", ft)).toBe("WON");
  });
  it("laisse en attente ce qui ne se règle pas avec le score", () => {
    expect(settleMarket("Mi-temps", "1", ft, null)).toBeNull();
    expect(settleMarket("Remboursé si nul", "1", { h: 1, a: 1 })).toBeNull();
    expect(settleMarket("Score exact", "Autre", ft)).toBeNull();
    expect(settleByScore("Mi-temps", "X", 3, 1, ht)).toBe("WON");
    expect(settleByScore("1X2", "1", 3, 1)).toBe("WON");
  });
});
