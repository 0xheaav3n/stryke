import { describe, expect, it } from "vitest";
import { buildDayReview, reviewOffset, tally, type ReviewMatchIn, type ReviewPickIn } from "./day-review";

const now = new Date("2026-12-17T23:30:00Z");
const match = (id: string, over: Partial<ReviewMatchIn> = {}): ReviewMatchIn => ({
  id,
  label: `${id}A – ${id}B`,
  competition: "Ligue 1",
  kickoff: new Date("2026-12-17T19:00:00Z"),
  status: "FINISHED",
  homeScore: 2,
  awayScore: 1,
  htHome: 1,
  htAway: 0,
  ...over,
});
const pick = (matchId: string, market: string, selection: string, odds: number, over: Partial<ReviewPickIn> = {}): ReviewPickIn => ({
  matchId,
  market,
  selection,
  odds,
  extra: false,
  unpriced: false,
  confiance: "moyenne",
  result: null,
  createdAt: new Date("2026-12-17T10:00:00Z"),
  ...over,
});

describe("bilan du jour", () => {
  it("règle chaque proposition sur le score et sépare jouées et non jouées", () => {
    const r = buildDayReview({
      day: "2026-12-17",
      now,
      matches: [match("m1"), match("m2", { homeScore: 0, awayScore: 0, htHome: 0, htAway: 0 })],
      picks: [
        pick("m1", "1X2", "1", 1.8),
        pick("m1", "Les deux équipes marquent", "Oui", 2.0, { extra: true }),
        pick("m2", "1X2", "2", 3.0),
        pick("m2", "Plus/Moins 2,5", "Moins de 2,5", 1.7, { extra: true }),
      ],
      played: [{ matchId: "m1", market: "1X2", selection: "1" }],
    });
    expect(r.complete).toBe(true);
    expect(r.lab).toMatchObject({ total: 4, won: 3, lost: 1, settled: 4 });
    expect(r.lab.profit).toBeCloseTo(0.8 + 1 - 1 + 0.7);
    expect(r.main).toMatchObject({ won: 1, settled: 2 });
    expect(r.played).toMatchObject({ total: 1, won: 1 });
    expect(r.played.profit).toBeCloseTo(0.8);
    expect(r.notPlayed).toMatchObject({ total: 3, won: 2 });
    expect(r.missed.map((m) => m.odds)).toEqual([2.0, 1.7]);
    // pronostic principal d'abord
    expect(r.matches[0]!.picks[0]!.extra).toBe(false);
    expect(r.matches[0]!.score).toBe("2-1");
  });

  it("attend la fin du dernier match", () => {
    const r = buildDayReview({
      day: "2026-12-17",
      now: new Date("2026-12-17T20:00:00Z"),
      matches: [match("m1"), match("m2", { status: "LIVE", homeScore: 1, awayScore: 0, kickoff: new Date("2026-12-17T19:45:00Z") })],
      picks: [pick("m1", "1X2", "1", 1.8), pick("m2", "1X2", "1", 2.1)],
      played: [],
    });
    expect(r.complete).toBe(false);
    expect(r.pending).toBe(1);
  });

  it("ne bloque pas sur un match reporté ou sans score après le délai", () => {
    const r = buildDayReview({
      day: "2026-12-17",
      now,
      matches: [match("m1", { status: "POSTPONED", homeScore: null, awayScore: null }), match("m2", { status: "LIVE", homeScore: null, awayScore: null, kickoff: new Date("2026-12-17T14:00:00Z") })],
      picks: [pick("m1", "1X2", "1", 1.8), pick("m2", "1X2", "1", 2.1)],
      played: [],
    });
    expect(r.complete).toBe(true);
    expect(r.matches.map((m) => m.picks[0]!.outcome).sort()).toEqual(["UNVERIFIABLE", "VOID"]);
    expect(r.lab.settled).toBe(0);
    expect(r.lab.profit).toBeNull();
  });

  it("marque non vérifiable un marché que le score seul ne règle pas", () => {
    const r = buildDayReview({ day: "d", now, matches: [match("m1")], picks: [pick("m1", "Buteur", "Mbappé", 2.5)], played: [] });
    expect(r.matches[0]!.picks[0]!.outcome).toBe("UNVERIFIABLE");
    expect(r.unverifiable).toBe(1);
    expect(r.lab.settled).toBe(0);
  });

  it("rend la mise d'un « remboursé si nul » sur un match nul", () => {
    const r = buildDayReview({ day: "d", now, matches: [match("m1", { homeScore: 1, awayScore: 1 })], picks: [pick("m1", "Remboursé si nul", "1", 1.4)], played: [] });
    expect(r.matches[0]!.picks[0]!.outcome).toBe("VOID");
    expect(r.unverifiable).toBe(0);
  });

  it("dédoublonne une proposition du billet reprise par une analyse du match", () => {
    const r = buildDayReview({
      day: "d",
      now,
      matches: [match("m1")],
      picks: [pick("m1", "1X2", "1", 1.8), pick("m1", "1X2", "1", 1.85, { extra: true, createdAt: new Date("2026-12-17T15:00:00Z") })],
      played: [],
    });
    expect(r.lab.total).toBe(1);
    expect(r.matches[0]!.picks[0]).toMatchObject({ odds: 1.85, extra: false });
  });

  it("garde le résultat déjà réglé et exclut du gain les propositions sans cote", () => {
    const t = tally([
      { label: "", market: "", selection: "", odds: 2, extra: false, unpriced: true, confiance: null, outcome: "WON", played: false },
      { label: "", market: "", selection: "", odds: 1.5, extra: false, unpriced: false, confiance: null, outcome: "LOST", played: false },
    ]);
    expect(t).toMatchObject({ won: 1, lost: 1, priced: 1, profit: -1 });
    const r = buildDayReview({ day: "d", now, matches: [match("m1")], picks: [pick("m1", "Buteur", "X", 3, { result: "WON" })], played: [] });
    expect(r.matches[0]!.picks[0]!.outcome).toBe("WON");
  });

  it("montre la veille jusqu'au billet de midi", () => {
    expect(reviewOffset(9 * 60, 720)).toBe(-1);
    expect(reviewOffset(12 * 60, 720)).toBe(0);
  });
});
