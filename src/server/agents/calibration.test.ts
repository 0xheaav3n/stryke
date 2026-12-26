import { describe, expect, it } from "vitest";
import { addPairs, binOf, calibrate, emptyBins, fitCurve } from "./calibration";

const pairs = (p: number, n: number, rate: number) => Array.from({ length: n }, (_, i) => ({ p, hit: i < Math.round(n * rate) }));

describe("calibrage", () => {
  it("tranches", () => {
    expect(binOf(0.1)).toBe(0);
    expect(binOf(0.72)).toBe(6);
    expect(binOf(0.95)).toBe(7);
  });
  it("trop confiant sur les favoris : 75 % annoncés, 65 % passés → corrigé vers le bas, moins avec peu de cas", () => {
    const many = fitCurve(addPairs(emptyBins(), pairs(0.75, 900, 0.65)));
    expect(many[0]!.seen).toBeCloseTo(0.65, 2);
    expect(many[0]!.fixed).toBeCloseTo(0.66, 2);
    const few = fitCurve(addPairs(emptyBins(), pairs(0.75, 30, 0.6)));
    expect(few[0]!.fixed).toBeGreaterThan(0.7);
  });
  it("courbe croissante et interpolée", () => {
    const bins = addPairs(addPairs(emptyBins(), pairs(0.55, 400, 0.6)), pairs(0.65, 400, 0.55));
    const c = fitCurve(bins);
    expect(c[0]!.fixed).toBeLessThanOrEqual(c[1]!.fixed);
    const mid = (c[0]!.said + c[1]!.said) / 2;
    expect(calibrate(mid, c)).toBeCloseTo(mid + ((c[0]!.fixed - c[0]!.said) + (c[1]!.fixed - c[1]!.said)) / 2, 6);
    expect(calibrate(0.3, [])).toBe(0.3);
  });
});
