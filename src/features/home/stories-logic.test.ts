import { describe, expect, it } from "vitest";
import { countdown, nextIndex, shouldAutoOpen } from "./stories-logic";

describe("stories du jour", () => {
  it("s'ouvrent une fois par jour, seulement s'il y a des matchs", () => {
    expect(shouldAutoOpen(null, "2026-12-25", 3)).toBe(true);
    expect(shouldAutoOpen("2026-12-24", "2026-12-25", 3)).toBe(true);
    expect(shouldAutoOpen("2026-12-25", "2026-12-25", 3)).toBe(false);
    expect(shouldAutoOpen(null, "2026-12-25", 0)).toBe(false);
  });

  it("toucher à gauche recule, à droite avance, après le dernier on ferme", () => {
    expect(nextIndex(2, 4, 10, 390)).toBe(1);
    expect(nextIndex(0, 4, 10, 390)).toBe(0);
    expect(nextIndex(1, 4, 300, 390)).toBe(2);
    expect(nextIndex(3, 4, 300, 390)).toBe(-1);
  });

  it("compte à rebours lisible", () => {
    const now = new Date("2026-12-25T12:00:00Z");
    expect(countdown(new Date("2026-12-25T12:07:00Z"), now)).toBe("dans 7 min");
    expect(countdown(new Date("2026-12-25T15:28:00Z"), now)).toBe("dans 3 h 28");
    expect(countdown(new Date("2026-12-25T11:00:00Z"), now)).toBeNull();
  });
});
