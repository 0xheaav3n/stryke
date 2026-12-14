import { describe, expect, it } from "vitest";
import { plainChance, plainPick, plainText, plainValue } from "./plain";

const cands = [
  { ref: "C9", matchRef: "M3", matchLabel: "Swansea – Preston NE", market: "1X2", selection: "1" },
  { ref: "C2", matchRef: "M1", matchLabel: "Frosinone – Lazio", market: "1X2", selection: "2" },
  { ref: "C4", matchRef: "M1", matchLabel: "Frosinone – Lazio", market: "Plus/Moins 2,5", selection: "Plus de 2,5" },
];
const news = [{ ref: "N3", source: "L'Équipe · Football" }];

describe("langage courant du Lab", () => {
  it("paris en clair", () => {
    expect(plainPick(cands[0]!)).toBe("Victoire de Swansea");
    expect(plainPick({ matchLabel: "A – B", market: "1X2", selection: "X" })).toBe("Match nul");
    expect(plainPick(cands[2]!)).toBe("Plus de 2,5 buts");
    expect(plainPick({ matchLabel: "Inter – Lecce", market: "1X2", selection: "1" })).toBe("Victoire d'Inter");
  });

  it("références et sigles traduits", () => {
    expect(plainText("C9 Swansea (M3) offre la meilleure EV avec un écart de 12 pts.", cands, news)).toBe("Swansea offre la meilleure rentabilité avec un écart de 12 points.");
    expect(plainText("La Lazio est leader (N3, L'Équipe).", cands, news)).toBe("La Lazio est leader (L'Équipe).");
    expect(plainText("Je soutiens C4 sur M1 selon N3", cands, news)).toBe("Je soutiens Plus de 2,5 buts sur Frosinone – Lazio selon L'Équipe");
    expect(plainText("La Lazio domine selon L'Équipe N3.", cands, news)).toBe("La Lazio domine selon L'Équipe.");
    expect(plainText("Lazio en grande forme N3.", cands, news)).toBe("Lazio en grande forme (L'Équipe).");
    expect(plainText("Lazio en forme (N3, L'Équipe) N3", cands, news)).toBe("Lazio en forme (L'Équipe)");
    expect(plainText("C2 en Victoire de Lazio offre une sécurité", cands, news)).toBe("Victoire de Lazio offre une sécurité");
    expect(plainText("Écart entre p_marché et p_modèle, cote @2,20", cands, news)).toBe("Écart entre le marché et le modèle, cote à 2,20");
  });

  it("chances et rentabilité dites simplement", () => {
    expect(plainChance(0.62)).toBe("62 % de chances");
    expect(plainChance(0.15)).toBe("15 % de chances");
    expect(plainChance(0.04)).toBe("moins de 5 % de chances");
    expect(plainValue(0.05)).toMatch(/rentable/);
    expect(plainValue(-0.07)).toMatch(/trop basse/);
  });
});
