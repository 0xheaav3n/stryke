import { describe, expect, it } from "vitest";
import { compCode, formOf, ordinal, seasonRecord, sortCompetitions } from "./logic";

describe("classements", () => {
  it("ordre : Ligue 1, grands championnats, puis coupes d'Europe", () => {
    const l = sortCompetitions([
      { id: "real:fd-c-CL", name: "Ligue des champions" },
      { id: "real:fd-c-PD", name: "LaLiga" },
      { id: "real:fd-c-EL", name: "Ligue Europa" },
      { id: "real:fd-c-FL1", name: "Ligue 1" },
      { id: "real:fd-c-XYZ", name: "Autre" },
    ]);
    expect(l.map((c) => compCode(c.id))).toEqual(["FL1", "PD", "CL", "EL", "XYZ"]);
  });

  it("rang et forme", () => {
    expect([ordinal(1), ordinal(2)]).toEqual(["1er", "2e"]);
    expect(formOf([{ home: true, gf: 0, ga: 1 }, { home: false, gf: 2, ga: 2 }, { home: true, gf: 3, ga: 1 }])).toBe("DNV");
  });

  it("bilan de saison, à domicile et à l'extérieur", () => {
    const r = seasonRecord([
      { home: true, gf: 3, ga: 1 },
      { home: true, gf: 0, ga: 0 },
      { home: false, gf: 1, ga: 2 },
      { home: false, gf: 2, ga: 0 },
    ]);
    expect([r.won, r.drawn, r.lost, r.goalsFor, r.goalsAgainst, r.cleanSheets, r.over25, r.btts]).toEqual([2, 1, 1, 6, 3, 2, 2, 2]);
    expect(r.home).toEqual({ n: 2, won: 1, drawn: 1, lost: 0 });
    expect(r.away).toEqual({ n: 2, won: 1, drawn: 0, lost: 1 });
  });
});
