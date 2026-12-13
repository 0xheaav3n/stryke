import { describe, expect, it } from "vitest";
import { matchEvent, nameSimilarity } from "./names";

const at = new Date("2026-12-14T20:00:00Z");

describe("noms d'équipes", () => {
  it("reconnaît les variantes courantes", () => {
    expect(nameSimilarity("Brighton and Hove Albion", "Brighton & Hove Albion FC")).toBeGreaterThan(0.9);
    expect(nameSimilarity("Inter Milan", "FC Internazionale Milano")).toBeGreaterThan(0.9);
    expect(nameSimilarity("Bayern Munich", "FC Bayern München")).toBeGreaterThan(0.9);
    expect(nameSimilarity("Paris Saint Germain", "Paris Saint-Germain FC")).toBeGreaterThan(0.9);
    expect(nameSimilarity("Bournemouth", "AFC Bournemouth")).toBeGreaterThan(0.9);
  });
  it("distingue Real et Atlético Madrid", () => {
    expect(nameSimilarity("Atletico Madrid", "Real Madrid CF")).toBeLessThan(0.6);
  });
  it("apparie un événement seulement si les deux équipes et l'horaire concordent", () => {
    const cands = [
      { key: "a", kickoff: at, home: ["FC Internazionale Milano", "Inter"], away: ["AC Milan", "Milan"] },
      { key: "b", kickoff: at, home: ["Borussia Dortmund", "Dortmund"], away: ["FC Bayern München", "Bayern"] },
      { key: "c", kickoff: at, home: ["Borussia Mönchengladbach", "M'gladbach"], away: ["VfB Stuttgart", "Stuttgart"] },
    ];
    expect(matchEvent({ home: "Inter Milan", away: "AC Milan", kickoff: at }, cands)).toBe("a");
    expect(matchEvent({ home: "Borussia Dortmund", away: "Bayern Munich", kickoff: at }, cands)).toBe("b");
    expect(matchEvent({ home: "Borussia Monchengladbach", away: "VfB Stuttgart", kickoff: at }, cands)).toBe("c");
    expect(matchEvent({ home: "Inter Milan", away: "AC Milan", kickoff: new Date(at.getTime() + 86400_000) }, cands)).toBeNull();
    expect(matchEvent({ home: "Juventus", away: "Napoli", kickoff: at }, cands)).toBeNull();
  });
});
