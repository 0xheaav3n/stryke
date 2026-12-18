import { describe, expect, it } from "vitest";
import { duplicateIds, isDuplicateOf, type DupLike } from "./duplicates";

const leg = (market: string, selection: string, odds: number) => ({ market, selection, odds });
const combo = (id: string, at: string, o: Partial<DupLike> = {}): DupLike => ({
  id,
  stake: 3,
  odds: 2.93,
  market: "Combiné ×3",
  selection: "…",
  placedAt: new Date(at),
  status: "LOST",
  legs: [leg("Plus/Moins 2,5", "Plus de 2,5", 1.49), leg("1X2", "1", 1.64), leg("Double chance", "Frosinone ou Lazio", 1.2)],
  ...o,
});

describe("doublons", () => {
  it("même ticket importé deux fois avec une heure différente", () => {
    expect([...duplicateIds([combo("a", "2026-12-17T17:00:00Z"), combo("b", "2026-12-17T19:15:00Z")])]).toEqual(["b"]);
  });
  it("sélections dans un autre ordre, accents différents : toujours un doublon", () => {
    const b = combo("b", "2026-12-17T18:00:00Z", { legs: [leg("Double chance", "Frosinone ou Lazio", 1.2), leg("1x2", "1", 1.64), leg("Plus/Moins 2,5", "plus de 2,5", 1.49)] });
    expect(duplicateIds([combo("a", "2026-12-17T17:00:00Z"), b]).has("b")).toBe(true);
  });
  it("mise, cote ou sélection différente : pas un doublon", () => {
    const base = combo("a", "2026-12-17T17:00:00Z");
    expect(isDuplicateOf(combo("b", "2026-12-17T17:00:00Z", { stake: 4 }), [base])).toBe(false);
    expect(isDuplicateOf(combo("b", "2026-12-17T17:00:00Z", { legs: [leg("1X2", "1", 1.64)] , odds: 1.64 }), [base])).toBe(false);
  });
  it("le même pari rejoué deux jours plus tard n'est pas un doublon", () => {
    expect(duplicateIds([combo("a", "2026-12-15T17:00:00Z"), combo("b", "2026-12-17T17:00:00Z")]).size).toBe(0);
  });
  it("pari annulé ou de démo : ignoré", () => {
    expect(duplicateIds([combo("a", "2026-12-17T17:00:00Z", { status: "CANCELLED" }), combo("b", "2026-12-17T18:00:00Z")]).size).toBe(0);
    expect(duplicateIds([combo("a", "2026-12-17T17:00:00Z", { isDemo: true }), combo("b", "2026-12-17T18:00:00Z")]).size).toBe(0);
  });
});
