import { describe, expect, it } from "vitest";
import { buildKeyFacts, type FactResult, type FactStanding } from "./key-facts";

const J = "juv";
const M = "mon";
const d = (s: string) => new Date(s);
const r = (date: string, h: string, a: string, hs: number, as: number): FactResult => ({ kickoff: d(date), homeTeamId: h, awayTeamId: a, homeScore: hs, awayScore: as });
const row = (teamId: string, position: number, played: number, won: number, draw: number, lost: number, gf: number, ga: number): FactStanding => ({ teamId, position, played, won, draw, lost, goalsFor: gf, goalsAgainst: ga, points: won * 3 + draw });

// chiffres de Juventus – Monza (Serie A, 14 déc.) : classement et 5 derniers matchs
const table = [row(J, 7, 14, 7, 3, 4, 23, 15), row(M, 14, 14, 4, 1, 9, 22, 29), row("a", 1, 14, 11, 2, 1, 30, 10), row("b", 20, 14, 1, 2, 11, 9, 35), ...Array.from({ length: 16 }, (_, i) => row(`f${i}`, i + 2, 14, 5, 4, 5, 25, 20))];
const base = {
  now: d("2026-12-14T10:00:00Z"),
  kickoff: d("2026-12-14T19:45:00Z"),
  home: { id: J, name: "Juventus" },
  away: { id: M, name: "Monza" },
  table,
  homeForm: [r("2026-12-07", J, "udi", 4, 0), r("2026-11-30", "com", J, 3, 0), r("2026-11-23", J, "ven", 4, 0), r("2026-11-09", "fio", J, 2, 2), r("2026-11-02", J, "nap", 2, 0)],
  awayForm: [r("2026-12-11", M, "com", 2, 0), r("2026-12-06", "rom", M, 4, 0), r("2026-11-29", M, "fio", 3, 0), r("2026-11-22", M, "ata", 0, 1), r("2026-11-08", "bol", M, 2, 1)],
  season: [],
  homeScorers: [{ name: "Dušan Vlahović", goals: 8, penalties: 2 }],
  awayScorers: [],
  odds1x2: { home: 1.5, draw: 4.2, away: 6.5 },
  h2h: [],
};

describe("buildKeyFacts", () => {
  const facts = buildKeyFacts(base);
  const text = facts.map((f) => f.text).join("\n");
  it("résume la forme des deux équipes en clair", () => {
    expect(text).toContain("Juventus sur ses 5 derniers matchs : 3 victoires, 1 nul, 1 défaite (12 buts marqués, 5 encaissés).");
    expect(text).toContain("Monza sur ses 5 derniers matchs : 2 victoires, 3 défaites (6 buts marqués, 7 encaissés).");
  });
  it("donne le classement et l'écart de points", () => {
    expect(text).toContain("Juventus 7e (24 pts) contre Monza 14e (13 pts) : 11 points d'écart.");
  });
  it("traduit les cotes en favori et pourcentages", () => {
    expect(facts[0].text).toMatch(/^Juventus nettement favori selon les bookmakers : Juventus \d+ %/);
  });
  it("cite les buteurs et signale le peu de récupération", () => {
    expect(text).toContain("Buteurs de Juventus : Dušan Vlahović (8 buts dont 2 sur penalty).");
    expect(text).toContain("Monza a joué il y a 3 jours seulement");
  });
  it("ne signale l'attaque ou la défense que si elle est parmi les extrêmes", () => {
    expect(text).toMatch(/Monza marque 1,6 but par match.* et en encaisse 2,1 \(2e pire défense\)\./);
    expect(buildKeyFacts({ ...base, table: table.slice(0, 4) }).map((f) => f.text).join(" ")).not.toMatch(/meilleure|pire/);
  });
  it("omet un fait sans donnée et résume les confrontations quand elles existent", () => {
    expect(text).not.toContain("Face à face");
    const withH2h = buildKeyFacts({ ...base, h2h: [{ ...r("2025-04-10", M, J, 0, 2), homeName: "Monza", awayName: "Juventus" }, r("2024-09-01", J, M, 1, 1)] });
    expect(withH2h.find((f) => f.kind === "h2h")?.text).toMatch(/^Face à face \(2 matchs\) : Juventus 1 V, 1 N, 0 D ; dernier : Monza 0-2 Juventus/);
  });
});
