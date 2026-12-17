import { describe, expect, it } from "vitest";
import type { TableMatch } from "@/server/agents/analyst-report";
import { splitBillet } from "./billet-select";

let n = 0;
const m = (confiance: TableMatch["confiance"], over: Partial<TableMatch> = {}): TableMatch =>
  ({
    ref: `M${++n}`,
    matchId: `m${n}`,
    label: `A${n} – B${n}`,
    competition: "L1",
    kickoff: `2026-12-18T${String(10 + n).padStart(2, "0")}:00:00Z`,
    pick: { p: 0.6, odds: 1.7 } as TableMatch["pick"],
    confiance,
    price: "juste",
    voices: [],
    fallback: false,
    data: [],
    ...over,
  }) as TableMatch;

describe("billet : les meilleurs en avant", () => {
  it("garde 5 confiances fortes au plus", () => {
    const all = [...Array.from({ length: 7 }, () => m("forte")), m("moyenne"), m("faible")];
    const { best, rest } = splitBillet(all);
    expect(best).toHaveLength(5);
    expect(best.every((x) => x.confiance === "forte")).toBe(true);
    expect(rest).toHaveLength(4);
  });

  it("complète avec la confiance moyenne jusqu'à 3, jamais avec la faible", () => {
    const { best } = splitBillet([m("faible"), m("moyenne"), m("forte"), m("moyenne"), m("moyenne")]);
    expect(best.map((x) => x.confiance)).toEqual(["forte", "moyenne", "moyenne"]);
    expect(splitBillet([m("faible"), m("faible")]).best).toEqual([]);
  });

  it("écarte les pronostics de secours et les matchs sans pronostic", () => {
    const { best, rest } = splitBillet([m("forte", { fallback: true }), m("forte", { pick: null }), m("forte")]);
    expect(best).toHaveLength(1);
    expect(rest).toHaveLength(2);
    expect(rest[rest.length - 1]!.pick).toBeNull();
  });

  it("préfère une bonne cote, puis la plus forte chance", () => {
    const a = m("forte", { price: "basse" });
    const b = m("forte", { price: "bonne" });
    const c = m("forte", { price: "bonne", pick: { p: 0.8, odds: 1.3 } as TableMatch["pick"] });
    expect(splitBillet([a, b, c]).best).toEqual([c, b, a]);
  });
});
