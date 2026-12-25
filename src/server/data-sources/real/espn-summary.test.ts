import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/espn-summary.json";
import { minuteOf, parseSummary, positionOf, type EspnSummary } from "./espn-summary";

describe("parseSummary (fiche ESPN d'un match terminé)", () => {
  const p = parseSummary(fixture as EspnSummary)!;

  it("statistiques d'équipe, mêmes clés que Flashscore", () => {
    const by = Object.fromEntries(p.stats.map((s) => [s.key, s]));
    expect(by.possession).toMatchObject({ home: 41.4, away: 58.6, unit: " %" });
    expect(by.shots).toMatchObject({ home: 13, away: 17 });
    expect(by.shots_on_target).toMatchObject({ home: 3, away: 6 });
    expect(by.corners).toMatchObject({ home: 6, away: 8 });
    expect(by.pass_accuracy!.home).toBeGreaterThan(1);
  });

  it("joueurs entrés en jeu seulement, avec leurs stats", () => {
    expect(p.players.length).toBeGreaterThanOrEqual(22);
    expect(p.players.every((x) => x.ref.startsWith("espn:"))).toBe(true);
    const goals = p.players.filter((x) => x.side === "AWAY").reduce((a, x) => a + x.goals, 0);
    expect(goals).toBe(2);
    expect(p.players.filter((x) => x.side === "HOME").reduce((a, x) => a + x.goals, 0)).toBe(0);
    const shots = p.players.filter((x) => x.side === "AWAY").reduce((a, x) => a + x.shots, 0);
    expect(shots).toBeGreaterThan(0);
    expect(p.players.filter((x) => x.starter && x.side === "HOME")).toHaveLength(11);
  });

  it("compositions et systèmes", () => {
    expect(p.formations).toEqual({ home: "3-4-3", away: "4-5-1" });
    expect(p.lineups.filter((l) => l.side === "HOME" && l.position === "GK" && l.starter)).toHaveLength(1);
  });

  it("cartons avec minute et camp", () => {
    expect(p.cards[0]).toEqual({ minute: 33, side: "HOME", type: "YELLOW", player: "Hugo Burcio" });
    expect(p.cards.filter((c) => c.side === "AWAY")).toHaveLength(3);
  });

  it("couleurs officielles des clubs", () => {
    expect(p.colors).toEqual({ home: ["#6cace4", "#004996"], away: ["#ca3624", "#000000"] });
  });

  it("refuse une fiche sans équipes", () => {
    expect(parseSummary({})).toBeNull();
  });

  it("postes ESPN ramenés à quatre lignes", () => {
    expect(["G", "CD-L", "RB", "CM-R", "LM", "AM", "CF-L", "F", "SUB"].map(positionOf)).toEqual(["GK", "DF", "DF", "MF", "MF", "MF", "FW", "FW", null]);
    expect(p.players.filter((x) => x.starter).every((x) => x.position)).toBe(true);
  });

  it("minute d'une horloge ESPN", () => {
    expect(minuteOf("45'+2'")).toBe(45);
    expect(minuteOf("84'")).toBe(84);
    expect(minuteOf("")).toBeNull();
  });
});
