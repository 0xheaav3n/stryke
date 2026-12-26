import { describe, expect, it } from "vitest";
import { marketGap, provisionalWhy, rankBets, verdictText, type VerdictBet } from "./match-verdict";

const names = { home: "Bruges", away: "Charleroi" };
const B = (label: string, market: string, selection: string, p: number, odds: number): VerdictBet => ({ label, market, selection, p, odds, ev: p * odds - 1 });

describe("avis du Lab sur un match", () => {
  it("3 paris au plus, du plus sûr au plus risqué, sans doublon", () => {
    const r = rankBets([B("Plus de 2,5 buts", "OU", "o", 0.61, 1.85), B("Bruges ou nul", "DC", "1X", 0.85, 1.25), B("x", "OU", "o", 0.61, 1.85), B("Tresoldi", "Buteur", "T", 0.34, 3.4), B("z", "BTTS", "y", 0.5, 2)]);
    expect(r.map((b) => b.label)).toEqual(["Bruges ou nul", "Plus de 2,5 buts", "Tresoldi"]);
  });
  it("verdicts", () => {
    const o = { home: 0.72, draw: 0.16, away: 0.12 };
    expect(verdictText(o, names, [B("Plus de 2,5 buts", "OU", "o", 0.61, 1.85)], { home: 1.45, away: 7 })).toBe("Bruges doit gagner, mais sa cote (1,45) est trop basse. Mieux vaut jouer « Plus de 2,5 buts ».");
    expect(verdictText(o, names, [B("Bruges gagne", "1X2", "1", 0.72, 1.5)], { home: 1.5, away: 7 })).toBe("Bruges devrait gagner, et la cote le paie bien.");
    expect(verdictText({ home: 0.38, draw: 0.29, away: 0.33 }, names, [], { home: null, away: null })).toBe("Match serré, pas de pari conseillé.");
    expect(verdictText(o, names, [], { home: null, away: null })).toBe("Bruges favori, mais aucune cote ne paie assez le risque : pas de pari.");
  });
  it("écart avec les bookmakers à partir de 8 points", () => {
    expect(marketGap({ home: 0.72, draw: 0.16, away: 0.12 }, { home: 0.64, draw: 0.2, away: 0.16 }, names)).toEqual({ team: "Bruges", lab: 0.72, market: 0.64 });
    expect(marketGap({ home: 0.66, draw: 0.2, away: 0.14 }, { home: 0.64, draw: 0.2, away: 0.16 }, names)).toBeNull();
  });
  it("pourquoi provisoire", () => {
    const w = provisionalWhy(names, { home: ["V", "V", "N", "V", "V"], away: ["D", "V", "N", "D", "N"] }, { home: 2.5, away: 1.2 }, B("Plus de 2,5 buts", "OU", "o", 0.61, 1.85));
    expect(w.map((x) => x.text)).toEqual(["Bruges 4V 1N 0D · Charleroi 1V 2N 2D (5 derniers)", "Bruges 2,5 · Charleroi 1,2", "« Plus de 2,5 buts » : Lab 61 %, la cote 1,85 paie +13 %."]);
  });
});
