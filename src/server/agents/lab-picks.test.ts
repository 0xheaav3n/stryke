import { describe, expect, it } from "vitest";
import { labPicks, minOddsFor, seriesOf, sideOf, verdictOf, type PicksInput } from "./lab-picks";

const g = (gf: number, ga: number) => ({ gf, ga });
const base = (over: Partial<PicksInput> = {}): PicksInput => ({
  names: { home: "Espanyol", away: "Barcelona" },
  lambdas: { home: 1.0, away: 2.1 },
  fix: (p) => p,
  games: { home: [g(1, 1), g(0, 2), g(2, 1), g(1, 3), g(0, 0), g(1, 2), g(2, 2), g(1, 0), g(0, 1), g(1, 1)], away: [g(3, 1), g(2, 0), g(4, 2), g(2, 1), g(1, 1), g(3, 0), g(2, 2), g(0, 1), g(2, 1), g(3, 2)] },
  players: { home: [], away: [] },
  odds: [],
  ...over,
});

describe("pronos du Lab", () => {
  it("côté d'une sélection", () => {
    expect(sideOf("Buts extérieur", "Plus de 1,5")).toBe("away");
    expect(sideOf("Double chance", "1X")).toBe("home");
    expect(sideOf("Plus/Moins 2,5", "Plus de 2,5")).toBeNull();
  });

  it("série rejouée du bon côté", () => {
    const s = seriesOf("Buts extérieur", "Plus de 1,5", base())!;
    // Barcelona (à l'extérieur) : 8 matchs à 2 buts ou plus sur 10
    expect(s.text).toBe("8 des 10 derniers matchs de Barcelona");
    // Espanyol encaisse 2+ dans 4 matchs (rejoués comme s'il recevait)
    expect(s.hit).toBe(12);
    expect(s.n).toBe(20);
  });

  it("toujours un prono sûr, une surprise et un troisième pari, sans cote", () => {
    const r = labPicks(base())!;
    expect(r.picks.map((p) => p.kind)).toEqual(["sûr", "surprise", expect.any(String)]);
    const [safe, surprise] = r.picks;
    expect(safe!.p).toBeGreaterThanOrEqual(0.6);
    expect(safe!.minOdds).toBeGreaterThanOrEqual(1.2);
    expect(surprise!.minOdds).toBeGreaterThanOrEqual(1.8);
    expect(surprise!.minOdds).toBeLessThanOrEqual(3.2);
    expect(safe!.odds).toBeNull();
    expect(r.signals.length).toBeGreaterThan(2);
    expect(r.verdict.length).toBeGreaterThan(10);
  });

  it("la cote ne change pas le prono, elle ajoute la valeur", () => {
    const a = labPicks(base())!;
    const safe = a.picks[0]!;
    const b = labPicks(base({ odds: [{ market: safe.market, selection: safe.selection, price: 2 }] }))!;
    expect(b.picks[0]!.label).toBe(safe.label);
    expect(b.picks[0]!.value).toBeCloseTo(safe.p * 2 - 1);
  });

  it("joueur : tir cadré d'un titulaire, avec sa série", () => {
    const r = labPicks(base({ players: { home: [], away: [{ playerRef: "x", name: "R. Lewandowski", score: 0.4, startRate: 0.9, scorerOdds: null, shotOnTarget: 0.78, sot: { hit: 9, n: 10 } }] } }))!;
    const p = r.picks.find((x) => x.kind === "joueur")!;
    expect(p.label).toBe("R. Lewandowski : 1 tir cadré ou plus");
    expect(p.minOdds).toBe(minOddsFor(0.78));
    expect(p.series!.text).toContain("9 de ses 10");
  });

  it("verdict lisible", () => {
    expect(verdictOf({ market: "Buts extérieur", selection: "Plus de 1,5", label: "" }, { home: "A", away: "B" })).toBe("B marque, et pas qu'une fois.");
    expect(verdictOf({ market: "Plus/Moins 2,5", selection: "Moins de 2,5", label: "" }, { home: "A", away: "B" })).toBe("Match fermé : peu de buts attendus.");
  });
});
