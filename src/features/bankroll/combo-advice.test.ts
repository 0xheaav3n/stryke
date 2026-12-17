import { describe, expect, it } from "vitest";
import { comboAdvice, type AdviceLeg } from "./combo-advice";

const leg = (matchId: string, odds: number, p: number | null, confiance: AdviceLeg["confiance"]): AdviceLeg => ({ matchId, label: `Pari ${matchId}`, odds, p, confiance });

describe("comboAdvice", () => {
  it("rien à dire sur un pari vide", () => {
    expect(comboAdvice([])).toEqual({ tips: [], suggest: null });
  });

  it("un simple à petite cote propose d'ajouter un pronostic fort d'un autre match", () => {
    const pool = [leg("a", 1.35, 0.7, "forte"), leg("b", 1.6, 0.62, "forte"), leg("c", 2.1, 0.5, "moyenne")];
    const r = comboAdvice([leg("a", 1.35, 0.7, "forte")], pool);
    expect(r.tips.some((t) => t.text.includes("gain est modeste"))).toBe(true);
    expect(r.suggest?.matchId).toBe("b");
  });

  it("un combiné donne la chance que tout passe et pointe le maillon faible", () => {
    const r = comboAdvice([leg("a", 1.8, 0.55, "forte"), leg("b", 2.4, 0.4, "faible")]);
    expect(r.tips[0]!.text).toContain("22 %");
    expect(r.tips.some((t) => t.tone === "warn" && t.text.includes("Pari b"))).toBe(true);
  });

  it("met en garde au-delà de 4 sélections et sur les cotes minuscules", () => {
    const legs = ["a", "b", "c", "d", "e"].map((id) => leg(id, 1.22, null, null));
    const texts = comboAdvice(legs).tips.map((t) => t.text).join(" ");
    expect(texts).toContain("Plus de 4 sélections");
    expect(texts).toContain("sous 1,25");
  });
});
