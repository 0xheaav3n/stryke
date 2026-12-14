import { describe, expect, it } from "vitest";
import { ruleTurn } from "./rule-votes";
import type { Candidate } from "./quant-engine";

const mk = (ref: string, pMarket: number, pModel: number | null, odds: number, extra: Partial<Candidate> = {}): Candidate => {
  const pFinal = pModel === null ? pMarket : 0.75 * pMarket + 0.25 * pModel;
  return { ref, matchRef: "M1", matchId: ref, matchLabel: "A – B", competition: "L", market: "1X2", selection: "1", odds, bookmaker: "Winamax", winamax: odds, books: 5, pMarket, pModel, pFinal, ev: pFinal * odds - 1, value: false, fresh: true, margin: 0.05, ...extra };
};

describe("votes par règles (IA indisponible)", () => {
  const cands = [mk("C1", 0.6, 0.62, 1.62), mk("C2", 0.4, 0.55, 2.6), mk("C3", 0.3, 0.29, 2.9), mk("C4", 0.5, 0.5, 2.0, { margin: 0.09 })];
  it("Data Scientist : POUR si modèle et marché concordent, CONTRE s'ils divergent", () => {
    const t = ruleTurn("DATA_SCIENTIST", cands, [], 0);
    expect(t.votes.find((v) => v.candidate === "C1")?.vote).toBe("POUR");
    expect(t.votes.find((v) => v.candidate === "C2")?.vote).toBe("CONTRE");
  });
  it("Scout : ne vote pas sans IA et le dit", () => {
    const t = ruleTurn("SCOUT", cands, [], 3);
    expect(t.votes).toEqual([]);
    expect(t.points[0]).toMatch(/3 article/);
  });
  it("Quant puis Contrarian : meilleures EV soutenues, risques relevés sur ces choix", () => {
    const q = ruleTurn("QUANT", cands, [], 0);
    expect(q.votes.filter((v) => v.vote === "POUR").map((v) => v.candidate)[0]).toBe("C2");
    const prior = q.votes.map((v) => ({ ...v, vote: v.vote === "POUR" ? ("POUR" as const) : ("CONTRE" as const), agentId: "QUANT" }));
    const c = ruleTurn("CONTRARIAN", cands, prior, 0);
    expect(c.votes.find((v) => v.candidate === "C2")).toMatchObject({ vote: "CONTRE" }); // écart 15 pts
    expect(c.votes.find((v) => v.candidate === "C4")).toMatchObject({ vote: "CONTRE" }); // marge 9 %
    expect(c.votes.find((v) => v.candidate === "C1")).toMatchObject({ vote: "POUR" });
  });
});
