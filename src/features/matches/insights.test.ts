import { describe, expect, it } from "vitest";
import { keyPlayers, matrixShare, outcomeOf, PLAYER_METRICS, playerProfile, positionAverage, radarPoints, series, TEAM_METRICS, teamProfile, topScores, type PlayerGame, type PlayerLine, type TeamGame } from "./insights";

const opp = { name: "Adversaire", shortName: "ADV", crestUrl: null };
const game = (gf: number, ga: number, stats: TeamGame["stats"] = {}, i = 0): TeamGame => ({ matchId: `m${i}`, kickoff: new Date(2026, 10, i + 1), home: i % 2 === 0, opponent: opp, gf, ga, stats });
const metric = (key: string) => TEAM_METRICS.find((m) => m.key === key)!;

describe("scénario", () => {
  const matrix = [
    [0.1, 0.08, 0.02],
    [0.15, 0.12, 0.05],
    [0.2, 0.18, 0.1],
  ];
  it("les trois scores les plus probables", () => {
    expect(topScores(matrix).map((s) => `${s.home}-${s.away}`)).toEqual(["2-0", "2-1", "1-0"]);
  });
  it("1N2 et parts de scores", () => {
    const o = outcomeOf(matrix);
    expect(o.home).toBeCloseTo(0.15 + 0.2 + 0.18);
    expect(o.draw).toBeCloseTo(0.1 + 0.12 + 0.1);
    expect(o.home + o.draw + o.away).toBeCloseTo(1);
    expect(matrixShare(matrix, (h, a) => h + a > 2)).toBeCloseTo(0.05 + 0.18 + 0.1);
  });
});

describe("séries", () => {
  const games = [game(0, 1, { corners: [3, 6] }, 0), game(2, 1, { corners: [7, 2] }, 1), game(1, 1, {}, 2), game(3, 0, { corners: [5, 5] }, 3)];
  it("taux de réussite d'un seuil et moyenne", () => {
    const s = series(games, metric("gf"));
    expect(s.values).toEqual([0, 2, 1, 3]);
    expect(s.hits).toBe(3);
    expect(s.average).toBeCloseTo(1.5);
    expect(series(games, metric("total"), 3).hits).toBe(2);
    expect(series(games, metric("btts")).hits).toBe(2);
  });
  it("une stat absente ne compte ni pour ni contre", () => {
    const s = series(games, metric("corners"), 5);
    expect(s.values).toEqual([3, 7, null, 5]);
    expect(s.n).toBe(3);
    expect(s.hits).toBe(2);
    expect(series(games, metric("corners_all"), 10).hits).toBe(1);
  });
  it("joueur absent d'un match : valeur inconnue", () => {
    const pg: PlayerGame[] = [
      { matchId: "a", kickoff: new Date(), opponent: opp, line: { goals: 1, assists: 1, shots: 3, shotsOnTarget: 2, foulsSuffered: 0, yellow: 0, red: 0 } },
      { matchId: "b", kickoff: new Date(), opponent: opp, line: null },
    ];
    const s = series(pg, PLAYER_METRICS.find((m) => m.key === "ga")!);
    expect(s.values).toEqual([2, null]);
    expect(s.n).toBe(1);
    expect(s.hits).toBe(1);
  });
});

describe("face-à-face", () => {
  it("profil d'une équipe par match", () => {
    const p = teamProfile([game(2, 0, { shots: [12, 8], possession: [55, 45] }, 0), game(1, 1, { shots: [8, 10] }, 1)])!;
    expect(p.goalsFor).toBe(1.5);
    expect(p.shots).toBe(10);
    expect(p.possession).toBe(55);
    expect(p.btts).toBe(0.5);
    expect(p.cleanSheets).toBe(0.5);
    expect(p.corners).toBeNull();
    expect(teamProfile([])).toBeNull();
  });

  const line = (ref: string, o: Partial<PlayerLine>): PlayerLine => ({ playerRef: ref, name: ref, position: "FW", goals: 0, assists: 0, shots: 0, shotsOnTarget: 0, foulsSuffered: 0, yellow: 0, red: 0, ...o });

  it("profil d'un joueur et joueurs clés", () => {
    const lines = [line("a", { goals: 1, shots: 4 }), line("a", { goals: 1, assists: 1, shots: 2, position: "MF" }), line("a", { shots: 3 }), line("b", { assists: 1 }), line("b", {}), line("g", { position: "GK" }), line("g", { position: "GK" }), line("c", { goals: 3 })];
    const a = playerProfile(lines.filter((l) => l.playerRef === "a"))!;
    expect(a).toMatchObject({ games: 3, goals: 2, assists: 1, position: "FW" });
    expect(a.perGame.shots).toBe(3);
    expect(keyPlayers(lines).map((p) => p.playerRef)).toEqual(["a", "b"]);
  });

  it("radar : moyenne du poste à mi-rayon", () => {
    const pros = Array.from({ length: 6 }, (_, i) => playerProfile([line(`p${i}`, { goals: 1, shots: 2 }), line(`p${i}`, { goals: 0, shots: 2 }), line(`p${i}`, { goals: 0, shots: 2 })])!);
    const avg = positionAverage(pros, "FW")!;
    expect(avg.goals).toBeCloseTo(1 / 3);
    expect(avg.shots).toBeCloseTo(2);
    expect(positionAverage(pros.slice(0, 3), "FW")).toBeNull();
    const pts = radarPoints({ goals: 1 / 3, assists: 0, shots: 6, shotsOnTarget: 0, foulsSuffered: 0 }, avg);
    expect(pts[0]!.r).toBeCloseTo(0.5);
    expect(pts[2]!.r).toBe(1);
    expect(pts[1]!.r).toBe(0);
  });
});
