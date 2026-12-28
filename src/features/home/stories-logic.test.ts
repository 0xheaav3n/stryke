import { describe, expect, it } from "vitest";
import { countdown, edge, nextIndex, shouldAutoOpen, storyReasons, trioState } from "./stories-logic";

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

  it("raisons courtes : argument du Lab d'une ligne, puis séries en cours", () => {
    const team = (name: string, form: string) => ({ name, short: name, crest: null, color: "#fff", form });
    const pick = { label: "Plus de 2,5 buts", probability: 0.62, odds: 1.7, why: "Les deux équipes marquent beaucoup à domicile. Le reste est long." };
    expect(storyReasons({ home: team("Barcelona", "NVVVV"), away: team("Elche", "VNDND"), pick })).toEqual([
      "🧠 Les deux équipes marquent beaucoup à domicile",
      "⚡ Barcelona : 4 victoires de suite",
    ]);
    expect(storyReasons({ home: team("A", "VDV"), away: team("B", "VNDD"), pick: null })).toEqual(["📉 B : 3 matchs sans victoire"]);
    expect(edge(pick)).toBeCloseTo(0.054, 3);
  });
});

describe("trioState", () => {
  it("validé quand les trois passent, perdu dès qu'un perd, en cours sinon", () => {
    expect(trioState([{ result: "WON" }, { result: "WON" }, { result: "WON" }]).state).toBe("WON");
    expect(trioState([{ result: "WON" }, { result: "LOST" }, { result: null }]).state).toBe("LOST");
    const s = trioState([{ result: "WON" }, { result: "WON" }, { result: null }]);
    expect(s).toEqual({ won: 2, lost: 0, pending: 1, state: "PENDING" });
  });
});
