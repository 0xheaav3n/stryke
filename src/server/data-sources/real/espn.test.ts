import { describe, expect, it } from "vitest";
import { espnLeagues, espnMatch, espnStandingRows, type EspnEvent } from "./espn";

const ev = (over: Partial<EspnEvent["status"]["type"]> & { clock?: string; hs?: string; as?: string; home?: string }): EspnEvent => ({
  id: "401878924",
  date: "2026-12-11T19:45Z",
  status: { displayClock: over.clock ?? "0'", type: { name: over.name ?? "STATUS_SCHEDULED", state: over.state ?? "pre", completed: over.completed } },
  competitions: [
    {
      venue: { fullName: "Cegeka Arena" },
      competitors: [
        { homeAway: "home", score: over.hs ?? "0", team: { id: "938", displayName: over.home ?? "Racing Genk", abbreviation: "GENK", logo: "https://a.espncdn.com/genk.png" } },
        { homeAway: "away", score: over.as ?? "0", team: { id: "5579", displayName: "OH Leuven", abbreviation: "OHL" } },
      ],
    },
  ],
});

describe("ESPN", () => {
  it("lit la liste des compétitions suivies", () => {
    expect(espnLeagues("FL2:fra.2,BE1:bel.1,ECL:uefa.europa.conf")).toEqual([
      { code: "FL2", slug: "fra.2", cup: false, table: true, area: null },
      { code: "BE1", slug: "bel.1", cup: false, table: true, area: null },
      { code: "ECL", slug: "uefa.europa.conf", cup: true, table: true, area: null },
    ]);
  });
  it("convertit un match terminé, à venir et en direct", () => {
    const done = espnMatch(ev({ name: "STATUS_FULL_TIME", state: "post", completed: true, hs: "0", as: "2" }), "BE1", [])!;
    expect(done.match).toMatchObject({ ref: "es-401878924", status: "FINISHED", homeScore: 0, awayScore: 2, competitionRef: "fd-c-BE1", homeTeamRef: "es-t-938" });
    expect(done.competition.name).toBe("Pro League (Belgique)");
    const pre = espnMatch(ev({}), "BE1", [])!;
    expect(pre.match).toMatchObject({ status: "SCHEDULED", homeScore: null });
    const live = espnMatch(ev({ name: "STATUS_SECOND_HALF", state: "in", clock: "90'+5'", hs: "1", as: "1" }), "BE1", [])!;
    expect(live.match.live).toMatchObject({ phase: "IN_PLAY", minute: 90, injuryTime: 5 });
    expect(espnMatch(ev({ name: "STATUS_POSTPONED", state: "post" }), "BE1", [])!.match.status).toBe("POSTPONED");
  });
  it("rattache en coupe d'Europe un club déjà suivi", () => {
    const m = espnMatch(ev({ home: "TSG Hoffenheim" }), "EL", [{ ref: "fd-t-2", name: "TSG 1899 Hoffenheim", shortName: "TSG", country: "Germany", aliases: ["Hoffenheim"], crest: null }])!;
    expect(m.match.homeTeamRef).toBe("fd-t-2");
  });
  it("lit un classement", () => {
    const stat = (name: string, value: number) => ({ name, value });
    const r = espnStandingRows({ children: [{ standings: { entries: [{ team: { id: "5807", displayName: "Union St.-Gilloise", logos: [{ href: "https://a.espncdn.com/usg.png" }] }, stats: [stat("rank", 1), stat("gamesPlayed", 14), stat("wins", 12), stat("ties", 2), stat("losses", 0), stat("pointsFor", 38), stat("pointsAgainst", 8), stat("points", 38)] }] } }] }, "BE1");
    expect(r.rows[0]).toMatchObject({ teamRef: "es-t-5807", position: 1, goalsFor: 38, goalsAgainst: 8, points: 38 });
    expect(r.teams[0]!.crest).toBe("https://a.espncdn.com/usg.png");
  });
});

describe("espnLeagues : coupes nationales", () => {
  it("accepte les identifiants ESPN avec « _ » et donne le pays des coupes nationales", () => {
    const l = espnLeagues("CDR:esp.copa_del_rey,TCP:por.taca.portugal,EL:uefa.europa,FL2:fra.2");
    expect(l.map((x) => [x.code, x.cup, x.area])).toEqual([
      ["CDR", true, "Spain"],
      ["TCP", true, "Portugal"],
      ["EL", true, null],
      ["FL2", false, null],
    ]);
  });
});
