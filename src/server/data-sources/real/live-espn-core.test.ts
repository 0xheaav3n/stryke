import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/espn-ita-live.json";
import { clockOf, findEvent, keepProgress, liveUpdateOf, sameTeam } from "./live-espn-core";
import type { EspnEvent } from "./espn";

const events = fixture.events as unknown as EspnEvent[];

describe("direct ESPN", () => {
  it("lit un match terminé avec ses buteurs", () => {
    const u = liveUpdateOf(events.find((e) => e.id === "401875032")!)!;
    expect(u.status).toBe("FINISHED");
    expect([u.homeScore, u.awayScore]).toEqual([3, 0]);
    expect(u.goals.map((g) => `${g.minute} ${g.side} ${g.player}${g.detail ? ` (${g.detail})` : ""}`)).toEqual([
      "28 HOME Eljif Elmas",
      "56 HOME Nikola Krstovic",
      "90 HOME Gianluca Scamacca (90'+1)",
    ]);
  });
  it("lit un match en cours avec sa minute", () => {
    const u = liveUpdateOf(events.find((e) => e.id === "401874783")!)!;
    expect(u).toMatchObject({ status: "LIVE", phase: "IN_PLAY", minute: 6, homeScore: 0, awayScore: 0, goals: [] });
  });
  it("lit l'horloge", () => {
    expect(clockOf("90'+5'")).toEqual({ minute: 90, extra: 5 });
    expect(clockOf("HT")).toEqual({ minute: null, extra: null });
  });
  it("retrouve le match par horaire et équipes", () => {
    const m = { id: "x", sourceRef: "fd-1", kickoff: new Date("2026-12-14T17:30:00Z"), home: { name: "Atalanta BC", aliases: [] }, away: { name: "Genoa CFC", aliases: [] } };
    expect(findEvent(m, events)?.id).toBe("401875032");
    expect(findEvent({ ...m, kickoff: new Date("2026-12-14T15:00:00Z") }, events)).toBeNull();
    expect(findEvent({ ...m, home: { name: "Juventus FC", aliases: [] } }, events)).toBeNull();
  });
  it("compare les noms d'équipes", () => {
    expect(sameTeam("FC Internazionale Milano", "Internazionale")).toBe(true);
    expect(sameTeam("Manchester City FC", "Manchester United")).toBe(true); // mot commun : l'horaire et l'adversaire départagent
    expect(sameTeam("Sporting Clube de Portugal", "Sporting CP")).toBe(true);
    expect(sameTeam("Lille OSC", "Lens")).toBe(false);
  });
  it("ne fait jamais reculer un match", () => {
    const live = { status: "LIVE", homeScore: 2, awayScore: 0 };
    expect(keepProgress(live, { status: "SCHEDULED", homeScore: null, awayScore: null })).toBe(live);
    expect(keepProgress(live, { status: "LIVE", homeScore: 1, awayScore: 0 })).toEqual(live);
    expect(keepProgress({ status: "FINISHED", homeScore: 3, awayScore: 0 }, live)).toEqual({ status: "FINISHED", homeScore: 3, awayScore: 0 });
    expect(keepProgress(live, { status: "FINISHED", homeScore: 3, awayScore: 0 })).toEqual({ status: "FINISHED", homeScore: 3, awayScore: 0 });
  });
});
