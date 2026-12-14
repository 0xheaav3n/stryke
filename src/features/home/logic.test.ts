import { describe, expect, it } from "vitest";
import { pickFeatured, strikes } from "./logic";

const bet = (status: string, day: number) => ({ status, placedAt: new Date(2026, 11, day), settledAt: new Date(2026, 11, day, 23) });

describe("strikes", () => {
  it("compte la série en cours et le record, sans tenir compte des remboursés", () => {
    const r = strikes([bet("WON", 1), bet("WON", 2), bet("WON", 3), bet("LOST", 4), bet("WON", 5), bet("VOID", 6), bet("WON", 7), bet("PENDING", 8)]);
    expect(r).toEqual({ current: 2, record: 3 });
  });
  it("vaut zéro sans pari réglé", () => {
    expect(strikes([bet("PENDING", 1)])).toEqual({ current: 0, record: 0 });
  });
});

describe("pickFeatured", () => {
  const m = (id: string, status: string, code: string, positions: [number | null, number | null], hour = 20) => ({ id, status, kickoff: new Date(2026, 11, 14, hour), competitionCode: code, positions });
  it("préfère un match à venir de la compétition la plus suivie, puis la meilleure affiche", () => {
    const r = pickFeatured([m("a", "FINISHED", "CL", [1, 2]), m("b", "SCHEDULED", "SA", [7, 14]), m("c", "SCHEDULED", "SA", [2, 4]), m("d", "SCHEDULED", "FL2", [1, 2])]);
    expect(r?.id).toBe("c");
  });
  it("renvoie null sans match", () => {
    expect(pickFeatured([])).toBeNull();
  });
});
