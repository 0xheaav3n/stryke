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
