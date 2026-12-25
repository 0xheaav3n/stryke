import { describe, expect, it } from "vitest";
import { playerProps, type TeamGameForPlayer } from "./player-props";

const line = (goals: number, sot: number, starter = true, assists = 0) => ({ starter, goals, assists, shotsOnTarget: sot });
const g = (teamGoals: number, l: TeamGameForPlayer["line"]): TeamGameForPlayer => ({ teamGoals, line: l });

describe("playerProps", () => {
  const striker = [g(2, line(1, 2)), g(1, line(0, 1)), g(3, line(2, 3)), g(0, line(0, 0)), g(2, line(1, 2)), g(1, line(0, 1)), g(2, line(1, 2)), g(2, line(1, 3))];
  it("attaquant titulaire qui marque souvent", () => {
    const p = playerProps(striker, "FW", 1.6, 1.6)!;
    expect(p.appear).toBe(1);
    expect(p.regular).toBe(true);
    expect(p.goalShare).toBeCloseTo((6 + 5 * 0.2) / (13 + 5));
    expect(p.score).toBeCloseTo(1 - Math.exp(-1.6 * p.goalShare));
    expect(p.shotOnTarget).toBeGreaterThan(0.75);
  });

  it("match plus offensif : chances plus hautes", () => {
    const a = playerProps(striker, "FW", 1.2, 1.6)!;
    const b = playerProps(striker, "FW", 2.2, 1.6)!;
    expect(b.score).toBeGreaterThan(a.score);
    expect(b.shotOnTarget).toBeGreaterThan(a.shotOnTarget);
  });

  it("absent des deux derniers matchs : chance de jouer réduite de moitié", () => {
    const hurt = [...striker.slice(0, 6), g(1, null), g(2, null)];
    const p = playerProps(hurt, "FW", 1.6, 1.6)!;
    // présence pondérée : 6 matchs joués (poids 1+1+1+1+1+2) sur un total de 11, puis ÷ 2
    expect(p.appear).toBeCloseTo((7 / 11) / 2);
    expect(p.score).toBeLessThan(playerProps(striker, "FW", 1.6, 1.6)!.score / 1.5);
  });

  it("remplaçant peu utilisé et défenseur sans but : chances faibles mais pas nulles", () => {
    const sub = [g(1, null), g(2, line(0, 0, false)), g(1, null), g(2, line(0, 1, false)), g(0, null)];
    const p = playerProps(sub, "MF", 1.4, 1.4)!;
    expect(p.regular).toBe(false);
    expect(p.score).toBeGreaterThan(0);
    expect(p.score).toBeLessThan(0.1);
    expect(playerProps([], "DF", 1, 1)).toBeNull();
  });
});
