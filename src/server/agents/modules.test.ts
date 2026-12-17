import { describe, expect, it } from "vitest";
import { formLines, h2hLines, loadLine, newsReliability, record, stakeLine, statAverage, statLine, timeline, timelineLines, type Game } from "./modules";

const day = (d: number) => new Date(Date.UTC(2026, 11, d, 20));
const g = (d: number, home: string, away: string, hs: number, as: number, extra: Partial<Game> = {}): Game => ({
  kickoff: day(d),
  competitionId: "L1",
  homeTeamId: home,
  awayTeamId: away,
  homeScore: hs,
  awayScore: as,
  stats: [],
  goals: [],
  ...extra,
});

describe("modules", () => {
  it("bilan vu par l'équipe, à domicile comme à l'extérieur", () => {
    const r = record([g(10, "A", "B", 2, 0), g(7, "C", "A", 1, 1), g(3, "D", "A", 3, 1)], "A");
    expect(r).toMatchObject({ n: 3, w: 1, d: 1, l: 1, gf: 4, ga: 4 });
    expect(r.ppm).toBeCloseTo(4 / 3);
  });

  it("forme 5/10/15 seulement si assez de matchs, et forme selon le niveau adverse", () => {
    const games = [g(14, "A", "B", 1, 0), g(12, "C", "A", 0, 2), g(10, "A", "D", 0, 1), g(8, "E", "A", 1, 1), g(6, "A", "F", 3, 0), g(4, "G", "A", 0, 0)];
    const rank: Record<string, number> = { B: 1, C: 2, D: 3, E: 6, F: 7, G: 8 };
    const lines = formLines("Alpha", games, "A", (id) => rank[id] ?? null, 8);
    expect(lines[0]).toContain("5 derniers");
    expect(lines.some((l) => l.includes("10 derniers"))).toBe(false);
    expect(lines.at(-1)).toContain("moitié haute : 2,00 pt/match (3 matchs)");
    expect(lines.at(-1)).toContain("moitié basse : 1,67 pt/match (3 matchs)");
    expect(formLines("Alpha", [], "A", () => null, 8)).toEqual(["Alpha : aucun match terminé en base"]);
  });

  it("moyenne d'une statistique : seulement sur les matchs qui la fournissent", () => {
    const games = [g(10, "A", "B", 1, 0, { stats: [{ key: "xg", home: 2, away: 0.5 }] }), g(7, "C", "A", 0, 0, { stats: [{ key: "xg", home: 1, away: 1 }] }), g(3, "A", "D", 0, 0)];
    const s = statAverage(games, "A", "xg");
    expect(s).toEqual({ made: 1.5, conceded: 0.75, n: 2 });
    expect(statLine("xG créés", "Alpha", s, 2)).toBe("Alpha : 1,50 xG créés par match, 0,75 concédés (2 matchs)");
    expect(statAverage(games, "A", "corners")).toBeNull();
    expect(statLine("corners", "Alpha", null)).toBeNull();
  });

  it("analyse temporelle : ignore les matchs aux buts incomplets, exige 4 matchs", () => {
    const games = [
      g(10, "A", "B", 2, 1, { goals: [{ minute: 5, side: "HOME" }, { minute: 80, side: "AWAY" }, { minute: 90, side: "HOME" }] }),
      g(8, "C", "A", 0, 1, { goals: [{ minute: 50, side: "AWAY" }] }),
      g(6, "A", "D", 0, 0),
      g(4, "A", "E", 2, 0, { goals: [{ minute: 20, side: "HOME" }] }), // un but non daté : ignoré
      g(2, "F", "A", 1, 0, { goals: [{ minute: 77, side: "HOME" }] }),
    ];
    const t = timeline(games, "A");
    expect(t.n).toBe(4);
    expect(t.scored).toEqual([1, 0, 0, 1, 0, 1]);
    expect(t.conceded).toEqual([0, 0, 0, 0, 0, 2]);
    expect(timelineLines("Alpha", t)[0]).toContain("3 buts marqués, 1 en première période et 2 en seconde");
    expect(timelineLines("Alpha", { ...t, n: 3 })).toEqual([]);
  });

  it("confrontations directes vues par l'équipe à domicile", () => {
    const lines = h2hLines([g(10, "B", "A", 1, 1), g(5, "A", "B", 3, 1)], "A", "Alpha", "Beta");
    expect(lines[0]).toBe("Confrontations en base (2) : Alpha 1 victoire, 1 nul, Beta 0 victoire");
    expect(lines[1]).toContain("3,00 buts par match ; les deux marquent 2 fois sur 2 ; plus de 2,5 buts 1 fois sur 2");
    expect(lines[2]).toBe("Dernière : Beta 1-1 Alpha (2026)");
    expect(h2hLines([], "A", "Alpha", "Beta")).toEqual([]);
  });

  it("enjeu au classement", () => {
    const table = Array.from({ length: 10 }, (_, i) => ({ position: i + 1, points: 30 - 3 * i }));
    expect(stakeLine("Alpha", 1, 30, table)).toBe("Alpha (1e) : leader avec 3 points d'avance");
    expect(stakeLine("Gamma", 6, 15, table)).toBe("Gamma (6e) : à 6 points de la 4e place, 3 points au-dessus de la zone rouge");
    expect(stakeLine("Omega", 10, 3, table)).toBe("Omega (10e) : relégable, à 9 points du maintien");
    expect(stakeLine("Alpha", 1, 30, table.slice(0, 5))).toBeNull();
  });

  it("charge de matchs et fiabilité des actualités", () => {
    expect(loadLine("Alpha", day(20), [day(17), day(13), day(1)])).toBe("Alpha : 3 jours de repos ; 2 matchs sur 7 jours, 2 sur 14, 3 sur 30");
    expect(loadLine("Alpha", day(20), [])).toBe("Alpha : calendrier récent non disponible");
    expect(newsReliability([])).toBe("Indisponible");
    expect(newsReliability(["D", "B"])).toBe("Fiable");
    expect(newsReliability(["E"])).toBe("Incertain");
  });
});
