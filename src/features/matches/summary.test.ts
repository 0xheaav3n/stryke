import { describe, expect, it } from "vitest";
import { goalLines, lastFive, matchTrends, playerTrends, readable, record, teamTrends } from "./summary";
import type { PlayerGame, TeamGame } from "./insights";

const opp = { name: "X", shortName: "X", crestUrl: null };
const g = (gf: number, ga: number, stats: TeamGame["stats"] = {}): TeamGame => ({ matchId: `${gf}-${ga}-${Math.random()}`, kickoff: new Date(), home: true, opponent: opp, gf, ga, stats });

describe("résumé du match", () => {
  const home = [g(3, 1), g(2, 2), g(4, 0), g(1, 0), g(3, 2), g(2, 1), g(0, 1), g(3, 1), g(2, 0), g(5, 1)];
  const away = [g(0, 2), g(1, 1), g(0, 3), g(2, 2), g(1, 3), g(0, 0), g(1, 2), g(0, 1), g(1, 1), g(0, 2)];

  it("résultats et forme", () => {
    expect(record(home)).toEqual({ won: 8, drawn: 1, lost: 1, n: 10 });
    expect(lastFive(home)).toEqual({ form: "VDVVV", points: 12 });
  });

  it("seuils de buts en X sur 10", () => {
    const o25 = goalLines(home, away).find((l) => l.key === "o25")!;
    expect(o25.home).toEqual({ hits: 7, n: 10 });
    expect(o25.away).toEqual({ hits: 4, n: 10 });
  });

  it("tendance n°1 : la plus forte des deux équipes ensemble", () => {
    const top = matchTrends(home, away)[0]!;
    expect(top.key).toBe("o25");
    expect(top.home.hits + top.away.hits).toBe(11);
  });

  it("séries d'une équipe : 7 sur 10 au moins, une stat absente est ignorée", () => {
    const t = teamTrends(away, "Elche", "away");
    expect(t[0]!.title).toBe("Elche encaisse");
    expect(t[0]!.text).toBe("A encaissé au moins un but dans 9 de ses 10 derniers matchs.");
    expect(t.some((x) => x.title.includes("corners"))).toBe(false);
  });

  it("joueurs : mesure la plus rare réussie souvent, et série en cours", () => {
    const line = (goals: number, sot: number) => ({ goals, assists: 0, shots: sot + 1, shotsOnTarget: sot, foulsSuffered: 0, yellow: 0, red: 0 });
    const games = (ls: (PlayerGame["line"])[]): PlayerGame[] => ls.map((l, i) => ({ matchId: String(i), kickoff: new Date(), opponent: opp, line: l }));
    const t = playerTrends([
      { name: "Buteur", side: "home", games: games([line(1, 2), line(0, 1), line(1, 1), null, line(1, 1), line(1, 2)]) },
      { name: "Tireur", side: "away", games: games([line(0, 1), line(0, 0), line(0, 1), line(0, 2), line(0, 1)]) },
      { name: "Peu joué", side: "away", games: games([line(1, 1), null, null, null]) },
    ]);
    expect(t.map((x) => [x.name, x.prop, x.rate.hits, x.rate.n, x.streak])).toEqual([
      ["Buteur", "Buteur", 4, 5, 3],
      ["Tireur", "1+ tir cadré", 4, 5, 3],
    ]);
  });

  it("couleur trop sombre éclaircie pour le texte", () => {
    expect(readable("#d3a90a")).toBe("light-dark(color-mix(in oklab, #d3a90a 62%, black), #d3a90a)");
    expect(readable("#c8102e")).toBe("#c8102e");
    expect(readable("#0b1f4b")).toContain("white");
  });
});
