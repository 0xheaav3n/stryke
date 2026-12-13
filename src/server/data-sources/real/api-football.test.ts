import { describe, expect, it } from "vitest";
import { afError, afLeagues, afMatch, matchKnownTeam, type AfFixture, type KnownTeam } from "./api-football";

const fx = (over: Partial<AfFixture["fixture"]["status"]> & { home?: string; away?: string; league?: number; country?: string } = {}): AfFixture => ({
  fixture: { id: 1552555, date: "2026-12-12T13:00:00+00:00", venue: { name: "Nouste Camp" }, status: { short: over.short ?? "FT", elapsed: over.elapsed ?? 90, extra: over.extra ?? null } },
  league: { id: over.league ?? 62, name: "Ligue 2", country: over.country ?? "France", round: "Regular Season - 15" },
  teams: { home: { id: 1297, name: over.home ?? "PAU", logo: "https://media.api-sports.io/football/teams/1297.png" }, away: { id: 1063, name: over.away ?? "Saint Etienne" } },
  goals: over.short === "NS" ? { home: null, away: null } : { home: 3, away: 3 },
  score: { halftime: { home: 1, away: 2 } },
});

const known: KnownTeam[] = [
  { ref: "fd-t-523", name: "Lyon", shortName: "OL", country: "France", aliases: ["Olympique Lyonnais", "Lyon", "OL"], crest: null },
  { ref: "fd-t-524", name: "PSG", shortName: "PSG", country: "France", aliases: ["Paris Saint-Germain FC", "PSG"], crest: null },
  { ref: "fd-t-1045", name: "Paris FC", shortName: "PFC", country: "France", aliases: ["Paris FC"], crest: null },
];

describe("API-Football", () => {
  it("convertit un match terminé de Ligue 2", () => {
    const c = afMatch(fx(), "fd-c-FL2", [])!;
    expect(c.match).toMatchObject({ ref: "af-1552555", competitionRef: "fd-c-FL2", homeTeamRef: "af-t-1297", awayTeamRef: "af-t-1063", status: "FINISHED", homeScore: 3, awayScore: 3, round: "Journée 15" });
    expect(c.match.live?.phase).toBeNull();
    expect(c.teams[0]).toMatchObject({ name: "PAU", shortName: "PAU", country: "France" });
  });

  it("direct : phase et minute fournies par la source, rien d'estimé", () => {
    const c = afMatch(fx({ short: "2H", elapsed: 67 }), "fd-c-FL2", [])!;
    expect(c.match.status).toBe("LIVE");
    expect(c.match.live).toMatchObject({ phase: "IN_PLAY", minute: 67, htHome: 1, htAway: 2 });
    expect(afMatch(fx({ short: "HT", elapsed: 45 }), "fd-c-FL2", [])!.match.live?.phase).toBe("PAUSED");
  });

  it("match à venir sans score, statut inconnu ignoré", () => {
    const c = afMatch(fx({ short: "NS", elapsed: null }), "fd-c-FL2", [])!;
    expect(c.match).toMatchObject({ status: "SCHEDULED", homeScore: null, awayScore: null });
    expect(afMatch(fx({ short: "XYZ" }), "fd-c-FL2", [])).toBeNull();
  });

  it("coupe d'Europe : rattache un club déjà suivi seulement si l'appariement est net", () => {
    expect(matchKnownTeam("Lyon", known)?.ref).toBe("fd-t-523");
    expect(matchKnownTeam("Paris", known)).toBeNull(); // PSG ou Paris FC : ambigu
    expect(matchKnownTeam("Midtjylland", known)).toBeNull();
    const c = afMatch(fx({ league: 3, country: "World", home: "Lyon", away: "Midtjylland" }), "fd-c-EL", known)!;
    expect(c.match.homeTeamRef).toBe("fd-t-523");
    expect(c.match.awayTeamRef).toBe("af-t-1063");
    expect(c.competition.country).toBe("Europe");
    expect(c.teams[0]!.aliases).toContain("Olympique Lyonnais");
  });

  it("erreurs renvoyées dans le corps", () => {
    expect(afError([])).toBeNull();
    expect(afError({ rateLimit: "Too many requests" })?.kind).toBe("minute");
    expect(afError({ requests: "You have reached the request limit for the day" })?.kind).toBe("daily");
    expect(afError({ plan: "Free plans do not have access to this date" })?.kind).toBe("other");
  });

  it("ligues configurées", () => {
    expect(afLeagues("FL2:62,EL:3")).toEqual([{ code: "FL2", id: 62 }, { code: "EL", id: 3 }]);
    expect(afLeagues("bad,FL2:x")).toEqual([]);
  });
});
