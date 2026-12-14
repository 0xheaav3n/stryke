import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ db: {} }));
vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }));
vi.mock("@/server/data-sources/auto-refresh", () => ({ dataFreshness: async () => ({}), refreshTick: async () => ({}) }));
const { withoutStaleLive } = await import("./live");

const m = (kickoff: string, livePhase: string | null = "IN_PLAY") => ({
  id: "x", competition: "L1", round: null, kickoff, status: "LIVE", livePhase, minute: 80, injuryTime: null, homeScore: 1, awayScore: 0,
  htHome: null, htAway: null, home: { name: "A", short: "A", crest: null }, away: { name: "B", short: "B", crest: null }, hasOdds: false, goals: [],
});
const board = (ms: ReturnType<typeof m>[]) => ({ source: "real", isReal: true, refreshedAt: null, error: null, intervalSeconds: 30, matches: ms });

describe("direct : match figé", () => {
  const now = new Date("2026-12-13T20:00:00Z").getTime();
  it("un match commencé il y a plus de 2 h 40 n'est plus affiché en cours", () => {
    expect(withoutStaleLive(board([m("2026-12-13T17:00:00Z")]), now).matches[0]!.status).toBe("UNCONFIRMED");
  });
  it("un match récent reste en direct", () => {
    expect(withoutStaleLive(board([m("2026-12-13T19:00:00Z")]), now).matches[0]!.status).toBe("LIVE");
  });
  it("la prolongation laisse plus de marge", () => {
    expect(withoutStaleLive(board([m("2026-12-13T17:10:00Z", "EXTRA_TIME")]), now).matches[0]!.status).toBe("LIVE");
  });
});
