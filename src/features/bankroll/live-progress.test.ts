import { describe, expect, it } from "vitest";
import { betLiveState, liveProgress } from "./live-progress";

describe("paris en direct", () => {
  it("résultat du match : en bonne voie ou à suivre, jamais acquis avant la fin", () => {
    const p = liveProgress("1X2", "1", 1, 0);
    expect(p.state).toBe("winning");
    expect(p.chance!).toBeGreaterThan(0.5);
    expect(liveProgress("Double chance", "X2", 1, 0).state).toBe("losing");
  });
  it("buts : acquis dès que la ligne est passée, perdu pour « moins de » dépassé", () => {
    expect(liveProgress("Plus/Moins 2.5 buts", "Plus de 2,5", 2, 1).state).toBe("won");
    expect(liveProgress("Plus/Moins 2.5 buts", "Moins de 2,5", 2, 1).state).toBe("lost");
    const open = liveProgress("Plus/Moins 2.5 buts", "Plus de 2,5", 1, 0);
    expect(open.state).toBe("losing");
    expect(open.chance!).toBeLessThan(0.5);
    expect(liveProgress("Les deux équipes marquent", "Oui", 1, 1).state).toBe("won");
  });
  it("marché inconnu, et état d'un combiné", () => {
    expect(liveProgress("Buteur", "Mbappé", 0, 0).state).toBe("unknown");
    expect(betLiveState([{ status: "WON", live: null }, { status: "PENDING", live: { state: "winning", chance: 0.7 } }])).toBe("winning");
    expect(betLiveState([{ status: "PENDING", live: { state: "losing", chance: 0.2 } }, { status: "PENDING", live: { state: "winning", chance: 0.8 } }])).toBe("losing");
    expect(betLiveState([{ status: "LOST", live: null }, { status: "PENDING", live: { state: "winning", chance: 0.8 } }])).toBe("lost");
  });
});

import { goalsNeeded } from "./live-progress";
describe("buts manquants", () => {
  it("plus de, les deux marquent", () => {
    expect(goalsNeeded("Plus/Moins 2.5 buts", "Plus de 2,5", 2, 0)).toBe(1);
    expect(goalsNeeded("Plus/Moins 2.5 buts", "Plus de 2,5", 2, 1)).toBe(0);
    expect(goalsNeeded("Les deux équipes marquent", "Oui", 0, 0)).toBe(2);
    expect(goalsNeeded("1X2", "1", 0, 0)).toBeNull();
  });
});
