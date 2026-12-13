import { describe, expect, it } from "vitest";
import { TurnOutSchema } from "./types";

const base = { replyTo: "NONE", confidence: 0.5, propose: false, legs: [], rationale: "" };

describe("TurnOutSchema · message", () => {
  it("refuse un nom de champ à la place d'une phrase", () => {
    expect(TurnOutSchema.safeParse({ ...base, message: "propose=false" }).success).toBe(false);
    expect(TurnOutSchema.safeParse({ ...base, message: '{"propose": false}' }).success).toBe(false);
  });
  it("accepte une vraie intervention", () => {
    const r = TurnOutSchema.safeParse({ ...base, message: "Sans cote sur M1, je ne propose rien : l'écart avec le modèle reste trop incertain." });
    expect(r.success).toBe(true);
  });
});

describe("TurnOutSchema · champs secondaires", () => {
  const message = "Votre estimation de 75 % me paraît trop sûre : l'échantillon de cinq matchs est très court.";
  it("une confiance en pourcentage est ramenée entre 0 et 1", () => {
    expect(TurnOutSchema.parse({ message, confidence: 70 }).confidence).toBeCloseTo(0.7);
  });
  it("une valeur aberrante ne fait pas rejeter l'intervention", () => {
    const r = TurnOutSchema.parse({ message, confidence: -3, replyTo: "Data Scientist" });
    expect(r.confidence).toBeNull();
    expect(r.replyTo).toBe("NONE");
  });
});
