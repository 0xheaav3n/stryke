import { describe, expect, it } from "vitest";
import { agentRecord, tierRecord } from "./lab-record";

const now = new Date("2026-12-13T12:00:00Z");
const ago = (d: number) => new Date(now.getTime() - d * 86400_000);

describe("bilan du Lab", () => {
  const options = [
    { risk: "PRUDENT", odds: 1.5, result: "WON", createdAt: ago(1), support: JSON.stringify({ legs: [{ pour: ["QUANT"] }] }), legs: [{ odds: 1.5, closingOdds: 1.4, result: "WON" }] },
    { risk: "PRUDENT", odds: 1.6, result: "LOST", createdAt: ago(10), support: JSON.stringify({ legs: [{ pour: ["QUANT", "SCOUT"] }] }), legs: [{ odds: 1.6, closingOdds: 1.6, result: "LOST" }] },
    { risk: "AUDACIEUX", odds: 5, result: null, createdAt: ago(2), support: null, legs: [{ odds: 2, closingOdds: null, result: null }] },
  ];
  it("réussite, ROI à mise fixe et CLV par niveau et par période", () => {
    const d30 = tierRecord(options, now, 30);
    const p = d30.find((r) => r.tier === "PRUDENT")!;
    expect(p).toMatchObject({ settled: 2, won: 1, pending: 0 });
    expect(p.roi).toBeCloseTo((0.5 - 1) / 2, 10);
    expect(p.clv).toBeCloseTo((1.5 / 1.4 - 1 + 0) / 2, 10);
    expect(d30.find((r) => r.tier === "AUDACIEUX")).toMatchObject({ settled: 0, pending: 1, roi: null });
    const d7 = tierRecord(options, now, 7).find((r) => r.tier === "PRUDENT")!;
    expect(d7).toMatchObject({ settled: 1, won: 1 });
    expect(d7.roi).toBeCloseTo(0.5, 10);
  });
  it("votes « pour » des spécialistes sur les sélections réglées", () => {
    const a = agentRecord(options, now, 30);
    expect(a.find((x) => x.agentId === "QUANT")).toEqual({ agentId: "QUANT", pour: 2, won: 1 });
    expect(a.find((x) => x.agentId === "SCOUT")).toEqual({ agentId: "SCOUT", pour: 1, won: 0 });
  });
});
