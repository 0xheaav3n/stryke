import { describe, expect, it } from "vitest";
import { catalogue, fitLambdas, marketTargets, unpricedOptions, byFamily, keyOf } from "./catalogue";

const p = (e: ReturnType<typeof catalogue>, m: string, s: string) => e.find((x) => x.market === m && x.selection === s)!.p;

describe("catalogue des probabilités", () => {
  const e = catalogue(1.6, 1.0);
  it("chaque marché somme à 1", () => {
    const byMarket = new Map<string, number>();
    for (const x of e) if (!["Double chance", "Remboursé si nul"].includes(x.market) && !x.market.includes("+")) byMarket.set(x.market, (byMarket.get(x.market) ?? 0) + x.p);
    for (const [m, s] of byMarket) if (!["Équipe marque", "Sans encaisser", "Gagne sans encaisser", "Marque dans les deux mi-temps", "Aucun but", "Buts 1re mi-temps", "Buts 2e mi-temps", "Buts domicile", "Buts extérieur", "Score mi-temps"].includes(m)) expect(s, m).toBeCloseTo(1, 3);
  });
  it("reste cohérent entre marchés", () => {
    expect(p(e, "Double chance", "1X")).toBeCloseTo(p(e, "1X2", "1") + p(e, "1X2", "X"), 6);
    expect(p(e, "Écart", "1:1") + p(e, "Écart", "1:2") + p(e, "Écart", "1:3+")).toBeCloseTo(p(e, "1X2", "1"), 6);
    expect(p(e, "Résultat + buts", "1|Plus de 2,5") + p(e, "Résultat + buts", "1|Moins de 2,5")).toBeCloseTo(p(e, "1X2", "1"), 6);
    // mi-temps / fin : la fin du match reconstruite par les deux périodes retrouve le 1X2
    const fin1 = ["1", "X", "2"].reduce((a, h) => a + p(e, "Mi-temps/Fin", `${h}/1`), 0);
    expect(fin1).toBeCloseTo(p(e, "1X2", "1"), 2);
    expect(p(e, "1X2", "1")).toBeGreaterThan(p(e, "1X2", "2"));
  });
  it("cale les buts attendus sur les cotes", () => {
    const t = marketTargets([
      { market: "1X2", selection: "1", price: 1.8 },
      { market: "1X2", selection: "X", price: 3.6 },
      { market: "1X2", selection: "2", price: 4.5 },
      { market: "Plus/Moins 2,5", selection: "Plus de 2,5", price: 1.85 },
      { market: "Plus/Moins 2,5", selection: "Moins de 2,5", price: 1.95 },
    ])!;
    const l = fitLambdas(t);
    const f = catalogue(l.home, l.away);
    expect(Math.abs(p(f, "1X2", "1") - t.p1)).toBeLessThan(0.02);
    expect(Math.abs(p(f, "Plus/Moins 2,5", "Plus de 2,5") - t.over25!)).toBeLessThan(0.02);
    expect(marketTargets([{ market: "1X2", selection: "1", price: 2 }])).toBeNull();
  });
  it("options sans cote : plausibles, variées, jamais un marché déjà coté", () => {
    const o = unpricedOptions(e, new Set([keyOf({ market: "1X2", selection: "1" })]), 6);
    expect(o.length).toBeGreaterThan(0);
    expect(o.length).toBeLessThanOrEqual(6);
    expect(o.every((x) => x.p >= 0.3 && x.p <= 1 / 1.2 && x.market !== "1X2")).toBe(true);
    expect(new Set(o.map((x) => x.market)).size).toBe(o.length);
    expect(byFamily(e).map((f) => f.family)).toContain("Combinés du match");
  });
});

describe("autres options : garde-fou", () => {
  it("écarte le contradictoire et la simple variante, garde l'angle différent", async () => {
    const { compatible } = await import("./catalogue");
    const nul = { market: "1X2", selection: "X" };
    expect(compatible(1.4, 1.3, nul, { market: "Double chance", selection: "12" })).toBe(false); // contradictoire
    expect(compatible(1.4, 1.3, { market: "1X2", selection: "1" }, { market: "Double chance", selection: "1X" })).toBe(false); // variante
    expect(compatible(1.4, 1.3, { market: "1X2", selection: "1" }, { market: "Écart", selection: "1:1" })).toBe(false); // variante
    expect(compatible(1.4, 1.3, nul, { market: "Buts 1re mi-temps", selection: "Plus de 0,5" })).toBe(true);
    expect(compatible(1.4, 1.3, { market: "1X2", selection: "1" }, { market: "Plus/Moins 2,5", selection: "Plus de 2,5" })).toBe(true);
  });
});
