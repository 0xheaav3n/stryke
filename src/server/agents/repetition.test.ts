import { describe, expect, it } from "vitest";
import { endAtSentence, isRepeat, repeatSource, similarity } from "./repetition";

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

describe("repeatSource", () => {
  // Tour 2 du débat 7B : le Quant a recopié le Data Scientist mot pour mot.
  const DS = "Les estimations initiales sont basées sur les moyennes de buts marqués et encaissés. Le modèle de Poisson suggère un total de buts attendus de 3,62, ce qui est cohérent avec nos estimations initiales.";
  const SCOUT = "Je ne sais rien des absences ni du contexte récent des équipes, car la section ACTUALITÉS est indiquée comme indisponible.";
  it("désigne l'intervention recopiée", () => {
    expect(repeatSource(DS, [SCOUT, DS])).toBe(1);
  });
  it("-1 quand rien n'est repris", () => {
    expect(repeatSource(SCOUT, [DS])).toBe(-1);
  });
});

describe("endAtSentence", () => {
  it("revient à la dernière phrase complète d'un message coupé", () => {
    const cut = "Je n'ai rien à ajouter. Les objections précédentes ont déjà été formulées et discutées dans les tours précédents. Sans cotes";
    expect(endAtSentence(cut)).toBe("Je n'ai rien à ajouter. Les objections précédentes ont déjà été formulées et discutées dans les tours précédents.");
  });
  it("laisse intact un message terminé", () => {
    expect(endAtSentence("Aucun pari sans cote.")).toBe("Aucun pari sans cote.");
  });
});
