import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { realProvider } from "./provider";
import { ProviderSnapshotSchema } from "@/server/validation/provider";

/** Réponses au format documenté des deux API (football-data.org v4, The Odds API v4). */
const fdMatches = {
  matches: [
    {
      id: 1, utcDate: "2026-12-14T20:00:00Z", status: "TIMED", matchday: 16, stage: "REGULAR_SEASON", area: { name: "England" },
      competition: { id: 2021, name: "Premier League", code: "PL" },
      homeTeam: { id: 57, name: "Arsenal FC", shortName: "Arsenal", tla: "ARS" }, awayTeam: { id: 61, name: "Chelsea FC", shortName: "Chelsea", tla: "CHE" },
      score: { fullTime: { home: null, away: null } },
    },
    {
      id: 2, utcDate: "2026-12-06T15:00:00Z", status: "FINISHED", matchday: 15, stage: "REGULAR_SEASON", area: { name: "England" },
      competition: { id: 2021, name: "Premier League", code: "PL" },
      homeTeam: { id: 61, name: "Chelsea FC", shortName: "Chelsea", tla: "CHE" }, awayTeam: { id: 57, name: "Arsenal FC", shortName: "Arsenal", tla: "ARS" },
      score: { fullTime: { home: 1, away: 1 } },
    },
  ],
};
const fdStandings = {
  competition: { code: "PL", name: "Premier League" }, area: { name: "England" },
  standings: [{ type: "TOTAL", table: [
    { position: 1, team: { id: 57, name: "Arsenal FC", shortName: "Arsenal", tla: "ARS" }, playedGames: 15, form: "W,W,D", won: 11, draw: 3, lost: 1, points: 36, goalsFor: 30, goalsAgainst: 10 },
    { position: 4, team: { id: 61, name: "Chelsea FC", shortName: "Chelsea", tla: "CHE" }, playedGames: 15, form: null, won: 8, draw: 4, lost: 3, points: 28, goalsFor: 25, goalsAgainst: 15 },
  ] }],
};
const odds = [
  {
    id: "ev1", commence_time: "2026-12-14T20:00:00Z", home_team: "Arsenal", away_team: "Chelsea",
    bookmakers: ["Unibet", "Betclic"].map((title, i) => ({
      key: title.toLowerCase(), title,
      markets: [{ key: "h2h", outcomes: [{ name: "Arsenal", price: 1.9 + i * 0.05 }, { name: "Chelsea", price: 4 }, { name: "Draw", price: 3.6 }] }],
    })),
  },
];

const env = { ...process.env };
beforeEach(() => {
  process.env.FOOTBALL_DATA_TOKEN = "test";
  process.env.ODDS_API_KEY = "test";
  process.env.FOOTBALL_COMPETITIONS = "PL";
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const body = url.includes("the-odds-api") ? odds : url.includes("/standings") ? fdStandings : fdMatches;
    return new Response(JSON.stringify(body), { status: 200, headers: { "x-requests-remaining": "480" } });
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  process.env = { ...env };
});

describe("fournisseur réel", () => {
  const now = new Date("2026-12-13T12:00:00Z");
  const window = { from: new Date("2026-11-29T00:00:00Z"), to: new Date("2026-12-20T00:00:00Z") };

  it("produit un instantané valide, avec cotes appariées et classement", async () => {
    const snap = await realProvider.fetchSnapshot(window, now, { lastOddsFetch: null });
    expect(ProviderSnapshotSchema.safeParse(snap).success).toBe(true);
    const upcoming = snap.matches.find((m) => m.ref === "fd-1")!;
    expect(upcoming.odds?.find((o) => o.selection === "1")).toMatchObject({ price: 1.95, bookmaker: "Betclic", books: 2 });
    expect(snap.matches.find((m) => m.ref === "fd-2")!.odds).toBeNull(); // match terminé : cotes non touchées
    expect(snap.standings).toHaveLength(2);
    expect(snap.notes?.join(" ")).toContain("crédits The Odds API restants : 480");
  });

  it("n'appelle pas The Odds API si les cotes sont récentes", async () => {
    const snap = await realProvider.fetchSnapshot(window, now, { lastOddsFetch: new Date(now.getTime() - 10 * 60_000) });
    expect(snap.matches.every((m) => m.odds === null)).toBe(true);
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.some(([u]) => String(u).includes("the-odds-api"))).toBe(false);
  });

  it("refuse de démarrer sans clé football-data.org", async () => {
    delete process.env.FOOTBALL_DATA_TOKEN;
    await expect(realProvider.fetchSnapshot(window, now)).rejects.toThrow(/FOOTBALL_DATA_TOKEN/);
  });
});
