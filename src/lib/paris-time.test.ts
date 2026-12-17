import { describe, expect, it } from "vitest";
import { parisMinutes } from "./paris-time";

describe("parisMinutes", () => {
  it("heure d'hiver : UTC+1", () => {
    expect(parisMinutes(new Date("2026-12-17T11:00:00Z"))).toBe(12 * 60);
    expect(parisMinutes(new Date("2026-12-17T09:30:00Z"))).toBe(10 * 60 + 30);
  });
  it("heure d'été : UTC+2", () => {
    expect(parisMinutes(new Date("2026-07-01T10:00:00Z"))).toBe(12 * 60);
  });
  it("minuit vaut 0", () => {
    expect(parisMinutes(new Date("2026-12-16T23:00:00Z"))).toBe(0);
  });
});
