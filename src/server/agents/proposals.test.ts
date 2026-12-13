import { describe, expect, it } from "vitest";
import { checkProposal, proposalEdge } from "./proposals";

const now = new Date("2026-12-13T12:00:00Z");
const table = [
  {
    ref: "M1", id: "real:fd-1", label: "Arsenal – Chelsea", home: "Arsenal", away: "Chelsea", competition: "Premier League", status: "SCHEDULED",
    kickoff: new Date("2026-12-14T20:00:00Z"),
    odds: [
      { market: "1X2", selection: "1", price: 1.95, bookmaker: "Betclic" },
      { market: "Plus/Moins 2,5", selection: "Plus de 2,5", price: 1.85, bookmaker: "Unibet" },
    ],
  },
  {
    ref: "M2", id: "real:fd-2", label: "Lens – Lille", home: "Lens", away: "Lille", competition: "Ligue 1", status: "SCHEDULED",
    kickoff: new Date("2026-12-14T18:00:00Z"),
    odds: [{ market: "1X2", selection: "X", price: 3.3, bookmaker: "Winamax" }],
  },
  { ref: "M3", id: "real:fd-3", label: "A – B", home: "A", away: "B", competition: "X", status: "FINISHED", kickoff: new Date("2026-12-12T18:00:00Z"), odds: [{ market: "1X2", selection: "1", price: 2, bookmaker: "Y" }] },
];

describe("contrôle des propositions", () => {
  it("remplace la cote par celle de la base et calcule la cote totale", () => {
    const r = checkProposal([{ match: "M1", market: "1X2", selection: "Arsenal", estimatedProbability: 0.6 }, { match: "m2", market: "1X2", selection: "nul" }], table, now);
    expect(r.ok && r.legs.map((l) => [l.selection, l.odds, l.bookmaker])).toEqual([["1", 1.95, "Betclic"], ["X", 3.3, "Winamax"]]);
    expect(r.ok && r.totalOdds).toBe(6.44);
  });
  it("accepte 2.5 / Over comme formulation de Plus de 2,5", () => {
    expect(checkProposal([{ match: "M1", market: "Plus/Moins 2.5", selection: "Over 2.5" }], table, now).ok).toBe(true);
  });
  it("refuse une sélection non cotée, un match inconnu, terminé ou doublé", () => {
    expect(checkProposal([{ match: "M2", market: "1X2", selection: "1" }], table, now)).toMatchObject({ ok: false });
    expect(checkProposal([{ match: "M9", market: "1X2", selection: "1" }], table, now)).toMatchObject({ ok: false });
    expect(checkProposal([{ match: "M3", market: "1X2", selection: "1" }], table, now)).toMatchObject({ ok: false });
    expect(checkProposal([{ match: "M1", market: "1X2", selection: "1" }, { match: "M1", market: "Plus/Moins 2,5", selection: "Plus de 2,5" }], table, now)).toMatchObject({ ok: false });
  });
  it("calcule l'espérance seulement si toutes les probabilités sont données", () => {
    const r = checkProposal([{ match: "M1", market: "1X2", selection: "1", estimatedProbability: 0.55 }], table, now);
    expect(r.ok && proposalEdge(r.legs)!.expectedValue).toBeCloseTo(0.0725, 4);
    const r2 = checkProposal([{ match: "M1", market: "1X2", selection: "1" }], table, now);
    expect(r2.ok && proposalEdge(r2.legs)).toBeNull();
  });
});
