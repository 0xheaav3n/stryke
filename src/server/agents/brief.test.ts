import { describe, expect, it } from "vitest";
import { buildBrief } from "./brief";
import { fairProbabilities, poissonModel } from "./poisson";

describe("dossier des agents", () => {
  it("retire la marge proportionnellement", () => {
    const { margin, probs } = fairProbabilities([2, 3.5, 4]);
    expect(margin).toBeCloseTo(0.0357, 3);
    expect(probs.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
  });
  it("le modèle de Poisson refuse un échantillon trop petit et somme à 1", () => {
    expect(poissonModel({ played: 3, goalsFor: 5, goalsAgainst: 2 }, { played: 10, goalsFor: 10, goalsAgainst: 10 }, 1.4)).toBeNull();
    const m = poissonModel({ played: 15, goalsFor: 30, goalsAgainst: 12 }, { played: 15, goalsFor: 15, goalsAgainst: 25 }, 1.4)!;
    expect(m.p1 + m.px + m.p2).toBeCloseTo(1, 6);
    expect(m.p1).toBeGreaterThan(m.p2);
  });
  it("liste uniquement les sélections réellement cotées", () => {
    const brief = buildBrief(
      [
        {
          ref: "M1", competition: "Premier League", kickoff: new Date("2026-12-14T20:00:00Z"), home: "Arsenal", away: "Chelsea", isDemo: false,
          homeStanding: null, awayStanding: null, leagueGoalsPerTeamGame: null, homeRecent: [], awayRecent: [],
          odds: [
            { market: "1X2", selection: "1", price: 1.95, bookmaker: "Betclic", avgPrice: 1.92, books: 8 },
            { market: "1X2", selection: "X", price: 3.6, bookmaker: "Unibet", avgPrice: 3.5, books: 8 },
            { market: "1X2", selection: "2", price: 4.1, bookmaker: "Unibet", avgPrice: 4, books: 8 },
          ],
          oddsFetchedAt: new Date("2026-12-13T10:00:00Z"),
        },
      ],
      new Date("2026-12-13T12:00:00Z"),
    );
    expect(brief).toContain('[M1] Arsenal – Chelsea');
    expect(brief).toContain('sélection "1" : meilleure cote 1,95 (Betclic)');
    expect(brief).toContain("classement indisponible");
    expect(brief).not.toContain("DEMO");
  });
});

describe("dossier : écart modèle / marché", () => {
  it("affiche l'écart et l'espérance quand le classement le permet", () => {
    const st = (gf: number, ga: number) => ({ position: 1, played: 15, won: 8, draw: 4, lost: 3, goalsFor: gf, goalsAgainst: ga, points: 28, form: null });
    const brief = buildBrief(
      [
        {
          ref: "M1", competition: "PL", kickoff: new Date("2026-12-14T20:00:00Z"), home: "A", away: "B", isDemo: false,
          homeStanding: st(30, 10), awayStanding: st(15, 25), leagueGoalsPerTeamGame: 1.4, homeRecent: [], awayRecent: [],
          odds: [
            { market: "1X2", selection: "1", price: 2.1, bookmaker: "X", avgPrice: 2, books: 5 },
            { market: "1X2", selection: "X", price: 3.6, bookmaker: "X", avgPrice: 3.5, books: 5 },
            { market: "1X2", selection: "2", price: 4.2, bookmaker: "X", avgPrice: 4, books: 5 },
          ],
          oddsFetchedAt: null,
        },
      ],
      new Date("2026-12-13T12:00:00Z"),
    );
    expect(brief).toMatch(/sélection "1" : .*modèle de Poisson \d+,\d % \(écart [+-]\d+,\d pts ; espérance à la meilleure cote [+-]\d+,\d %\)/);
  });
});
