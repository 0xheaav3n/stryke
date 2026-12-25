import { describe, expect, it } from "vitest";
import { scorerResult, splitLabel } from "./settle-extra";

describe("règlements hors score", () => {
  const lines = [
    { name: "Kylian Mbappé", goals: 2 },
    { name: "Vinícius Júnior", goals: 0 },
    { name: "Fermín López", goals: 1 },
    { name: "Marcos López", goals: 0 },
  ];
  it("buteur : nom complet, accents, initiale", () => {
    expect(scorerResult("Kylian Mbappe", lines)).toBe("WON");
    expect(scorerResult("Vinicius Junior", lines)).toBe("LOST");
    expect(scorerResult("F. López", lines)).toBe("WON");
    expect(scorerResult("Mbappé", lines)).toBe("WON");
  });
  it("buteur : homonymes ou joueur absent → réglage manuel", () => {
    expect(scorerResult("López", lines)).toBeNull();
    expect(scorerResult("Erling Haaland", lines)).toBeNull();
  });
  it("libellé de match", () => {
    expect(splitLabel("Lens – Lille")).toEqual(["Lens", "Lille"]);
    expect(splitLabel("Paris Saint-Germain - Olympique de Marseille")).toEqual(["Paris Saint-Germain", "Olympique de Marseille"]);
    expect(splitLabel("Combiné")).toBeNull();
  });
});

import { waitReason } from "./settle-extra";

describe("raison d'attente d'un pari", () => {
  const now = new Date("2026-12-25T20:00:00Z");
  const leg = (over: Partial<Parameters<typeof waitReason>[0][number]>) => ({ status: "PENDING", matchId: "m", competition: "Ligue 1", match: { kickoff: new Date("2026-12-25T21:00:00Z"), status: "SCHEDULED" }, ...over });
  it("rien pour un match à venir ou en cours", () => {
    expect(waitReason([leg({})], now)).toBeNull();
    expect(waitReason([leg({ match: { kickoff: new Date("2026-12-25T19:00:00Z"), status: "LIVE" } })], now)).toBeNull();
  });
  it("les cas qui bloquent", () => {
    expect(waitReason([leg({ matchId: null, match: null })], now)).toBe("Match non reconnu : à régler à la main");
    expect(waitReason([leg({ matchId: null, match: null, competition: "Compétition non suivie" })], now)).toBe("Compétition non suivie : à régler à la main");
    expect(waitReason([leg({ match: { kickoff: new Date("2026-12-25T15:00:00Z"), status: "FINISHED" } })], now)).toBe("Match terminé, marché à régler à la main");
    expect(waitReason([leg({ match: { kickoff: new Date("2026-12-25T15:00:00Z"), status: "SCHEDULED" } })], now)).toBe("En attente du résultat final");
    expect(waitReason([leg({ status: "WON", matchId: null, match: null })], now)).toBeNull();
  });
});
