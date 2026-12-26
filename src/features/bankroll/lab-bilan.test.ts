import { describe, expect, it } from "vitest";
import { betType, labBilan, seasonStartOf } from "./lab-bilan";

const now = new Date("2026-12-26T12:00:00Z");
const L = (market: string, odds: number, result: "WON" | "LOST", daysAgo: number, unpriced = false) => ({ market, odds, result, createdAt: new Date(now.getTime() - daysAgo * 86400_000), unpriced });

describe("bilan du Lab", () => {
  it("réussite et rentabilité par période", () => {
    const b = labBilan([L("1X2", 2, "WON", 1), L("1X2", 1.8, "LOST", 2), L("Plus/Moins 2.5 buts", 1.5, "WON", 20), L("Buteur", 3, "LOST", 100)], now);
    expect(b.d7).toEqual({ n: 2, won: 1, rate: 0.5, roi: 0 });
    expect(b.d30.n).toBe(3);
    expect(b.d30.roi).toBeCloseTo(0.5 / 3, 5);
    expect(b.season.n).toBe(4);
    expect(b.byType.map((x) => x.type)).toEqual(["Résultat", "Buts", "Buteur"]);
  });
  it("une cote juste compte dans la réussite, pas dans la rentabilité", () => {
    const b = labBilan([L("1X2", 2, "WON", 1, true), L("1X2", 2, "LOST", 1)], now);
    expect(b.d7.rate).toBe(0.5);
    expect(b.d7.roi).toBe(-1);
  });
  it("types de pari et début de saison", () => {
    expect(betType("Double chance")).toBe("Résultat");
    expect(betType("Les deux équipes marquent")).toBe("Les deux marquent");
    expect(seasonStartOf(now).toISOString().slice(0, 10)).toBe("2026-07-01");
    expect(seasonStartOf(new Date("2027-03-01T00:00:00Z")).toISOString().slice(0, 10)).toBe("2026-07-01");
  });
});
