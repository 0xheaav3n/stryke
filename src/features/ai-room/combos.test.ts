import { describe, expect, it } from "vitest";
import { dailyCombos } from "./combos";
import { whyPoints } from "./why-points";
import type { TableMatch } from "@/server/agents/analyst-report";

const now = new Date("2026-12-26T10:00:00Z");
const M = (id: string, odds: number, p: number, extra: Partial<TableMatch> = {}): TableMatch => ({
  ref: id, matchId: id, label: `${id} – X`, competition: "L", kickoff: "2026-12-26T18:00:00Z",
  home: { name: id, shortName: id, crest: null }, away: { name: "X", shortName: "X", crest: null },
  pick: { ref: "P", label: `${id} gagne`, market: "1X2", selection: "1", odds, bookmaker: "W", fr: true, fetchedAt: "", p, pMarket: p, pModel: p, ev: p * odds - 1, minOdds: 1 / p, refusal: null },
  confiance: "moyenne", price: "juste", voices: [], fallback: false, data: [], ...extra,
});

describe("combinés du jour", () => {
  it("un prudent à 2 sélections et un audacieux à 3 ou 4, avec chance et valeur", () => {
    const c = dailyCombos([M("A", 1.45, 0.72), M("B", 1.4, 0.74), M("C", 1.95, 0.57), M("D", 1.88, 0.58), M("E", 1.72, 0.61)], now);
    expect(c.map((x) => x.kind)).toEqual(["prudent", "audacieux"]);
    expect(c[0]!.legs).toHaveLength(2);
    expect(c[0]!.odds).toBeGreaterThanOrEqual(1.7);
    expect(c[1]!.legs.length).toBeGreaterThanOrEqual(3);
    expect(c[1]!.p).toBeCloseTo(c[1]!.legs.reduce((a, l) => a * l.p, 1), 6);
  });
  it("ignore les matchs commencés, les cotes justes et la confiance faible", () => {
    const started = M("A", 1.45, 0.72, { kickoff: "2026-12-26T09:00:00Z" });
    const weak = M("B", 1.5, 0.7, { confiance: "faible" });
    const fair = M("C", 1.6, 0.65);
    fair.pick!.unpriced = true;
    expect(dailyCombos([started, weak, fair, M("D", 1.5, 0.7)], now)).toEqual([]);
  });
});

describe("pourquoi en 3 points", () => {
  it("forme, enjeu et prix tirés des données", () => {
    const m = M("Real", 1.95, 0.57, {
      data: [
        { title: "04 · Forme et dynamique", status: "Confirmé", lines: ["Real, 5 derniers : 4V 0N 1D, 9-3, 2,40 pt/match", "Real, 10 derniers : 6V 2N 2D, 15-8, 2,00 pt/match", "Osasuna, 5 derniers : 1V 2N 2D, 4-6, 1,00 pt/match"] },
        { title: "03 · Joueurs", status: "Indisponible", lines: ["compositions non publiées", "absences non vérifiées : aucune actualité fiable, ne rien supposer"] },
        { title: "06 · Contexte du match", status: "Confirmé", lines: ["LaLiga · 16:15", "Real (8e) : à 3 points de la 4e place", "Osasuna (14e) : milieu de tableau, enjeu comptable limité"] },
      ],
    });
    const w = whyPoints(m);
    expect(w.map((x) => x.label)).toEqual(["Forme", "Enjeu", "Prix"]);
    expect(w[0]!.text).toBe("Real 4V 0N 1D · Osasuna 1V 2N 2D (5 derniers)");
    expect(w[1]!.text).toBe("Real (8e) : à 3 points de la 4e place");
    expect(w[2]!.text).toContain("la cote paie 11 % de plus");
  });
  it("sans données : les consultants complètent, le prix reste en dernier", () => {
    const m = M("Real", 1.95, 0.57, { voices: [{ id: "SCOUT", text: "Bonne série à domicile. Effectif complet." }, { id: "DATA_SCIENTIST", text: "Les tirs cadrés penchent pour Real." }] });
    expect(whyPoints(m).map((x) => [x.label, x.text])).toEqual([["À noter", "Bonne série à domicile."], ["À noter", "Les tirs cadrés penchent pour Real."], ["Prix", expect.stringContaining("cote 1,95")]]);
  });
});
