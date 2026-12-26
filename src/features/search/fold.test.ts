import { describe, expect, it } from "vitest";
import { matchScore, rankByName } from "./fold";

describe("recherche", () => {
  it("sans accents, début du nom puis d'un mot", () => {
    expect(matchScore("Atlético Madrid", "atletico")).toBe(0);
    expect(matchScore("Real Sociedad", "soc")).toBe(1);
    expect(matchScore("Real Sociedad", "ciedad")).toBe(2);
    expect(matchScore("Real Sociedad", "barca")).toBeNull();
  });
  it("classement des résultats", () => {
    const r = rankByName(["Real Madrid", "Real Sociedad", "Stade de Reims", "Monterreal"], "real", (x) => x, 10);
    expect(r).toEqual(["Real Madrid", "Real Sociedad", "Monterreal"]);
  });
  it("surnoms des clubs", () => {
    expect(matchScore("FC Barcelona", "Barca")).toBe(1);
    expect(matchScore("Paris Saint-Germain", "psg")).toBe(0);
    expect(matchScore("Manchester United", "man utd")).toBe(0);
  });
});
