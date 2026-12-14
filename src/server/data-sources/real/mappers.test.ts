import { describe, expect, it } from "vitest";
import { dateChunks, fdLive, fdMatch, fdTeam, type FdMatch } from "./football-data";
import { aggregateOdds, type OddsEvent } from "./odds-api";

const fd = (over: Partial<FdMatch> = {}): FdMatch => ({
  id: 537812,
  utcDate: "2026-12-14T20:00:00Z",
  status: "TIMED",
  matchday: 16,
  stage: "REGULAR_SEASON",
  area: { name: "England" },
  competition: { id: 2021, name: "Premier League", code: "PL" },
  homeTeam: { id: 57, name: "Arsenal FC", shortName: "Arsenal", tla: "ARS" },
  awayTeam: { id: 61, name: "Chelsea FC", shortName: "Chelsea", tla: "CHE" },
  score: { fullTime: { home: null, away: null } },
  ...over,
});

describe("football-data.org", () => {
  it("convertit un match à venir", () => {
    const r = fdMatch(fd())!;
    expect(r.match).toMatchObject({ ref: "fd-537812", status: "SCHEDULED", round: "Journée 16", homeScore: null, homeTeamRef: "fd-t-57" });
    expect(r.teams[0]).toMatchObject({ name: "Arsenal", shortName: "ARS" });
  });
  it("garde le score final réel et rejette un match terminé sans score", () => {
    expect(fdMatch(fd({ status: "FINISHED", score: { fullTime: { home: 2, away: 1 } } }))!.match).toMatchObject({ status: "FINISHED", homeScore: 2, awayScore: 1 });
    expect(fdMatch(fd({ status: "FINISHED" }))).toBeNull();
  });
  it("ignore une affiche dont une équipe est inconnue", () => {
    expect(fdMatch(fd({ awayTeam: { id: null, name: null } }))).toBeNull();
  });
  it("découpe la fenêtre en tranches de 10 jours", () => {
    const c = dateChunks(new Date("2026-11-15T00:00:00Z"), new Date("2026-12-20T00:00:00Z"));
    expect(c[0]).toEqual({ from: "2026-11-15", to: "2026-11-24" });
    expect(c.at(-1)!.to).toBe("2026-12-20");
    expect(c).toHaveLength(4);
  });
});

describe("The Odds API", () => {
  const ev: OddsEvent = {
    id: "e1",
    commence_time: "2026-12-14T20:00:00Z",
    home_team: "Arsenal",
    away_team: "Chelsea",
    bookmakers: [
      { key: "unibet_eu", title: "Unibet", markets: [
        { key: "h2h", outcomes: [{ name: "Arsenal", price: 1.9 }, { name: "Chelsea", price: 4.1 }, { name: "Draw", price: 3.6 }] },
        { key: "totals", outcomes: [{ name: "Over", price: 1.8, point: 2.5 }, { name: "Under", price: 2.0, point: 2.5 }] },
      ] },
      { key: "betclic", title: "Betclic", markets: [
        { key: "h2h", outcomes: [{ name: "Arsenal", price: 1.95 }, { name: "Chelsea", price: 3.9 }, { name: "Draw", price: 3.5 }] },
        { key: "totals", outcomes: [{ name: "Over", price: 1.85, point: 2.5 }, { name: "Under", price: 1.95, point: 2.5 }, { name: "Over", price: 1.3, point: 2 }] },
      ] },
      { key: "winamax_fr", title: "Winamax (FR)", markets: [{ key: "h2h", outcomes: [{ name: "Arsenal", price: 1.88 }] }] },
      { key: "betfair_ex_eu", title: "Betfair", markets: [{ key: "h2h", outcomes: [{ name: "Arsenal", price: 2.5 }, { name: "Chelsea", price: 5 }, { name: "Draw", price: 4 }] }] },
    ],
  };
  it("garde la meilleure cote, la moyenne et le nombre de bookmakers, sans les bourses", () => {
    const q = aggregateOdds(ev);
    expect(q.find((x) => x.selection === "1")).toEqual({ market: "1X2", selection: "1", price: 1.95, bookmaker: "Betclic", avgPrice: 1.91, books: 3, winamax: 1.88, betclic: 1.95 });
    expect(q.find((x) => x.selection === "2")).toMatchObject({ price: 4.1, bookmaker: "Unibet" });
    expect(q.find((x) => x.selection === "Plus de 2,5")).toMatchObject({ market: "Plus/Moins 2,5", price: 1.85 });
    expect(q.some((x) => x.market === "Plus/Moins 2")).toBe(false);
    expect(q).toHaveLength(5);
  });
});

describe("fdLive (direct)", () => {
  const base = {
    id: 1, utcDate: "2026-12-13T14:00:00Z", competition: { id: 1, name: "Premier League", code: "PL" },
    homeTeam: { id: 1, name: "Arsenal FC", tla: "ARS" }, awayTeam: { id: 2, name: "AFC Bournemouth", tla: "BOU" },
  };
  it("lit la minute seulement si la source la donne", () => {
    const m = fdLive({ ...base, status: "IN_PLAY", minute: "57", injuryTime: null, score: { fullTime: { home: 1, away: 0 }, halfTime: { home: 1, away: 0 }, duration: "REGULAR" } });
    expect(m).toMatchObject({ phase: "IN_PLAY", minute: 57, injuryTime: null, htHome: 1, htAway: 0 });
    const n = fdLive({ ...base, status: "IN_PLAY", score: { fullTime: { home: 0, away: 0 } } });
    expect(n.minute).toBeNull();
  });
  it("reconnaît la mi-temps, la prolongation et les tirs au but", () => {
    expect(fdLive({ ...base, status: "PAUSED", minute: 45, score: { fullTime: { home: 0, away: 0 } } }).phase).toBe("PAUSED");
    expect(fdLive({ ...base, status: "IN_PLAY", minute: 104, score: { fullTime: { home: 1, away: 1 }, duration: "EXTRA_TIME" } }).phase).toBe("EXTRA_TIME");
    expect(fdLive({ ...base, status: "IN_PLAY", score: { fullTime: { home: 1, away: 1 }, duration: "PENALTY_SHOOTOUT" } }).phase).toBe("PENALTY_SHOOTOUT");
  });
  it("ne renseigne rien hors direct et rejette les valeurs aberrantes", () => {
    expect(fdLive({ ...base, status: "TIMED", minute: 12, score: { fullTime: { home: null, away: null } } })).toMatchObject({ phase: null, minute: null });
    expect(fdLive({ ...base, status: "IN_PLAY", minute: "abc", score: { fullTime: { home: 0, away: 0 } } }).minute).toBeNull();
  });
  it("fdMatch transmet un score en direct", () => {
    const conv = fdMatch({ ...base, status: "IN_PLAY", minute: 12, score: { fullTime: { home: 2, away: 1 } } });
    expect(conv?.match).toMatchObject({ status: "LIVE", homeScore: 2, awayScore: 1, live: { phase: "IN_PLAY", minute: 12 } });
  });
});

describe("écusson", () => {
  it("garde l'URL https de la source, rejette le reste", () => {
    expect(fdTeam({ id: 674, name: "PSV", tla: "PSV", crest: "https://crests.football-data.org/674.png" }, null)?.crest).toBe("https://crests.football-data.org/674.png");
    expect(fdTeam({ id: 1, name: "X", crest: "javascript:alert(1)" }, null)?.crest).toBeNull();
    expect(fdTeam({ id: 1, name: "X" }, null)?.crest).toBeNull();
  });
});
