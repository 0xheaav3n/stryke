import { describe, expect, it } from "vitest";
import { calibration, evidenceLevel, labScore, uniquePicks, type ScoreLeg } from "./lab-score";

const at = new Date("2026-12-01T12:00:00Z");
const leg = (o: Partial<ScoreLeg>, i = 0): ScoreLeg => ({
  matchId: `m${i}`,
  market: "1X2",
  selection: "1",
  odds: 2,
  result: "WON",
  estimatedProbability: 0.5,
  marketProb: 0.5,
  modelProb: null,
  closingOdds: null,
  createdAt: new Date(at.getTime() + i * 1000),
  ...o,
});

describe("labScore", () => {
  it("score de Brier : 0,25 pour une pièce à 50 %", () => {
    const s = labScore([leg({ result: "WON" }, 1), leg({ result: "LOST" }, 2)]);
    expect(s.brierLab).toBeCloseTo(0.25);
    expect(s.brierMarket).toBeCloseTo(0.25);
    expect(s.n).toBe(2);
  });

  it("ignore les pronos non réglés et compte un même prono une seule fois", () => {
    const a = leg({ result: "WON" }, 1);
    const copy = { ...a, createdAt: new Date(at.getTime() + 99_000), result: "LOST" };
    expect(uniquePicks([copy, a])).toEqual([a]);
    const s = labScore([a, copy, leg({ result: null }, 3)]);
    expect(s.n).toBe(1);
    expect(s.won).toBe(1);
  });

  it("compétence du modèle : positive s'il prévoit mieux que le marché", () => {
    const legs = [
      leg({ result: "WON", marketProb: 0.5, modelProb: 0.7 }, 1),
      leg({ result: "LOST", marketProb: 0.5, modelProb: 0.3 }, 2),
    ];
    const s = labScore(legs);
    expect(s.modelN).toBe(2);
    expect(s.brierModel).toBeCloseTo(0.09);
    expect(s.skillVsMarket).toBeCloseTo(1 - 0.09 / 0.25);
  });

  it("le taux de réussite ne suffit pas : des favoris qui passent souvent peuvent perdre de l'argent", () => {
    // 100 favoris à 1,20 (83 % payés par la cote), 80 passent
    const legs = Array.from({ length: 100 }, (_, i) => leg({ odds: 1.2, result: i < 80 ? "WON" : "LOST", estimatedProbability: 0.8, marketProb: 0.8 }, i));
    const s = labScore(legs);
    expect(s.won).toBe(80);
    expect(s.edge).toBeCloseTo(0.8 - 1 / 1.2);
    expect(s.roi).toBeCloseTo((80 * 0.2 - 20) / 100);
    expect(s.needed).toBeNull();
    expect(s.level).toBe("REUSSITE");
  });

  it("statistique t et pronos nécessaires pour une vraie avance", () => {
    // cote 2 (50 % payés), 60 % de réussite sur 200 pronos
    const legs = Array.from({ length: 200 }, (_, i) => leg({ odds: 2, result: i % 5 < 3 ? "WON" : "LOST" }, i));
    const s = labScore(legs);
    expect(s.edge).toBeCloseTo(0.1);
    const sd = Math.sqrt((200 * 0.6 * 0.4) / 199);
    expect(s.t).toBeCloseTo(0.1 / (sd / Math.sqrt(200)), 5);
    expect(s.needed).toBe(Math.ceil(((2.33 * sd) / 0.1) ** 2));
    expect(s.level).toBe("PROFIT");
  });

  it("les options sans cote jouable n'entrent pas dans la preuve", () => {
    const s = labScore([leg({ unpriced: true }, 1), leg({}, 2)]);
    expect(s.n).toBe(2);
    expect(s.pricedN).toBe(1);
  });

  it("CLV : cote prise comparée à la clôture", () => {
    const s = labScore([leg({ odds: 2.2, closingOdds: 2 }, 1), leg({ odds: 2, closingOdds: 2 }, 2)]);
    expect(s.clv).toBeCloseTo(0.05);
    expect(s.clvN).toBe(2);
  });
});

describe("calibration", () => {
  it("regroupe par tranches de 10 points", () => {
    const bins = calibration([
      [0.62, 1],
      [0.68, 0],
      [0.15, 0],
      [1, 1],
    ]);
    expect(bins.map((b) => [b.from, b.n])).toEqual([
      [0.1, 1],
      [0.6, 2],
      [0.9, 1],
    ]);
    expect(bins[1]!.announced).toBeCloseTo(0.65);
    expect(bins[1]!.observed).toBeCloseTo(0.5);
  });
});

describe("evidenceLevel", () => {
  const base = { pricedN: 400, roi: 0.05, edge: 0.03, t: 3.2, clv: 0.02, clvN: 200 };
  it("du plus faible au plus fort", () => {
    expect(evidenceLevel({ ...base, pricedN: 10 })).toBe("AUCUNE");
    expect(evidenceLevel({ ...base, roi: -0.02, edge: -0.01, t: -1 })).toBe("REUSSITE");
    expect(evidenceLevel({ ...base, t: 1.5 })).toBe("PROFIT");
    expect(evidenceLevel({ ...base, clv: -0.01 })).toBe("AVANCE");
    expect(evidenceLevel(base)).toBe("PROUVE");
  });
});
