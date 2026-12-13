import { describe, expect, it } from "vitest";
import { isRepeat, similarity } from "./repetition";

// Phrases réellement produites par le modèle 3B lors du débat interrompu (tours 4 et 5).
const T4 = "CONTRARIAN : Je débats sur l'approche proposée par CHAIRMAN. Bien que les estimations de Poisson soient basées sur des données précises, elles ignorent les composants internes des équipes, comme les joueurs en forme.";
const T5 = "CONTRARIAN : Je débats sur l'approche proposée par CHAIRMAN. Bien que les estimations de Poisson soient basées sur des données précises, elles ignorent les composants internes des équipes, comme les joueurs en forme et les tactiques.";

describe("répétitions", () => {
  it("repère une intervention reformulée à l'identique", () => {
    expect(similarity(T4, T5)).toBeGreaterThan(0.8);
    expect(isRepeat(T5, [T4])).toBe(true);
  });
  it("laisse passer une vraie nouvelle intervention", () => {
    const other = "Le classement donne 34 points à M1 domicile contre 16 : l'écart de forme sur cinq matchs reste faible, je révise ma probabilité de victoire à 55 %.";
    expect(isRepeat(other, [T4])).toBe(false);
  });
  it("texte vide : jamais une répétition", () => {
    expect(similarity("", T4)).toBe(0);
  });
});
