import { describe, expect, it } from "vitest";
import { AnalystOutput, checkAnalysis, comboTier } from "./analyst-core";
import type { Candidate } from "./quant-engine";

const cand = (ref: string, matchRef: string, pFinal: number, odds: number, extra: Partial<Candidate> = {}): Candidate => ({
  ref,
  matchRef,
  matchId: `id-${matchRef}`,
  matchLabel: `Match ${matchRef}`,
  competition: "Ligue 1",
  market: "1X2",
  selection: "1",
  odds,
  bookmaker: "Betclic",
  winamax: null,
  books: 5,
  pMarket: pFinal,
  pModel: null,
  pFinal,
  ev: pFinal * odds - 1,
  value: false,
  fresh: true,
  margin: 0.05,
  ...extra,
});

const C = [
  cand("C1", "M1", 0.66, 1.45), // ev -4,3 %
  cand("C2", "M1", 0.2, 4.2),
  cand("C3", "M2", 0.58, 1.8), // ev +4,4 %
  cand("C4", "M3", 0.35, 2.5), // trop peu probable
  cand("C5", "M3", 0.7, 1.25), // ev -12,5 %
  cand("C6", "M4", 0.6, 1.6),
];
const refs = ["M1", "M2", "M3", "M4"];

describe("checkAnalysis", () => {
  it("garde les paris valides et explique les refus", () => {
    const out = AnalystOutput.parse({
      resume: "Journée calme.",
      matchs: [
        { ref: "M2", avis: "Lens solide.", pari: "C3", confiance: "forte", raisons: ["a", "b"], risque: "x" },
        { ref: "M1", avis: "Favori net.", pari: "C3", confiance: "bizarre" },
        { ref: "M9", avis: "inexistant", pari: "" },
      ],
      simples: [{ pari: "C3", pourquoi: "ok" }, { pari: "C4" }, { pari: "C5" }, { pari: "C3" }, { pari: "C99" }],
      combines: [{ paris: ["C1", "C3"], pourquoi: "sûr" }, { paris: ["C1", "C5"] }, { paris: ["C6"] }],
    });
    const r = checkAnalysis(out, C, refs);
    // ordre des matchs du dossier ; pari d'un autre match refusé ; confiance inconnue ramenée à « moyenne »
    expect(r.matches.map((m) => m.ref)).toEqual(["M1", "M2"]);
    expect(r.matches[0]!.pick).toBeNull();
    expect(r.matches[0]!.confiance).toBe("moyenne");
    expect(r.matches[1]!.pick?.ref).toBe("C3");
    expect(r.singles.map((s) => s.c.ref)).toEqual(["C3"]);
    expect(r.notes.some((n) => n.includes("trop peu probable"))).toBe(true);
    expect(r.notes.some((n) => n.includes("trop basse"))).toBe(true);
    expect(r.combos).toHaveLength(1);
    expect(r.combos[0]!.odds).toBe(2.61);
    expect(r.combos[0]!.p).toBeCloseTo(0.66 * 0.58);
  });

  it("refuse un combiné à deux paris du même match", () => {
    const out = AnalystOutput.parse({ resume: "", matchs: [], simples: [], combines: [{ paris: ["C1", "C2"] }] });
    expect(checkAnalysis(out, C, refs).combos).toHaveLength(0);
  });

  it("remplace les codes internes qui fuient dans les textes", () => {
    const out = AnalystOutput.parse({ resume: "Seul C3 (M2) passe ; M1 est trop serré.", matchs: [], simples: [], combines: [] });
    const r = checkAnalysis(out, C, refs, { M1: "Lens – Lille" });
    expect(r.resume).toBe("Seul Victoire de Match M2 passe ; Lens – Lille est trop serré.");
  });

  it("classe les combinés par niveau", () => {
    expect(comboTier(0.45)).toBe("PRUDENT");
    expect(comboTier(0.3)).toBe("EQUILIBRE");
    expect(comboTier(0.21)).toBe("AUDACIEUX");
  });
});
