import { describe, expect, it } from "vitest";
import { picksFor, priceSameMatch } from "./same-match";

// grille simple : deux Poisson indépendantes λ = 1,5 et 1,1
const pois = (l: number, k: number) => (Math.exp(-l) * l ** k) / [1, 1, 2, 6, 24, 120, 720, 5040, 40320][k]!;
const matrix = Array.from({ length: 9 }, (_, i) => Array.from({ length: 9 }, (_, j) => pois(1.5, i) * pois(1.1, j)));
const picks = picksFor("Lyon", "Nice");
const get = (...ids: string[]) => ids.map((id) => picks.find((p) => p.id === id)!);

describe("combiné d'un même match", () => {
  it("plus de 2,5 et les deux marquent vont ensemble : chance commune au-dessus du produit", () => {
    const r = priceSameMatch(matrix, get("o2.5", "btts"));
    expect(r.joint).toBeGreaterThan(r.naive * 1.2);
    expect(r.joint).toBeLessThanOrEqual(Math.min(...r.each));
  });

  it("victoire domicile et l'extérieur n'encaisse pas : chance commune en dessous du produit", () => {
    const r = priceSameMatch(matrix, get("1", "acs"));
    expect(r.joint).toBe(0);
    expect(r.impossible).toBe(true);
    const r2 = priceSameMatch(matrix, get("1", "u2.5"));
    expect(r2.joint).toBeLessThan(r2.naive * 1.05);
  });

  it("une seule sélection : chance commune = sa chance", () => {
    const r = priceSameMatch(matrix, get("1X"));
    expect(r.joint).toBeCloseTo(r.each[0]!);
    expect(r.naive).toBeCloseTo(r.joint);
  });

  it("libellés avec les noms des équipes et marchés reliés aux cotes", () => {
    expect(get("1")[0]).toMatchObject({ label: "Lyon", market: "1X2", selection: "1" });
    expect(get("o2.5")[0]).toMatchObject({ label: "Plus de 2,5 buts", market: "Plus/Moins 2,5", selection: "Plus de 2,5" });
  });
});
