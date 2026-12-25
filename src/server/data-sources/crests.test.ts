import { describe, expect, it } from "vitest";
import { localCrest } from "./crests";

const c = (name: string, country: string | null = null, shortName?: string) => localCrest({ name, country, shortName });

describe("logos à jour des clubs", () => {
  it("retrouve les noms des deux sources", () => {
    expect(c("Paris Saint-Germain FC", "France", "PSG")).toBe("/logos/clubs/france/paris-saint-germain.png");
    expect(c("Paris FC", "France")).toBe("/logos/clubs/france/paris-fc.png");
    expect(c("Olympique de Marseille", "France", "Marseille")).toBe("/logos/clubs/france/marseille.png");
    expect(c("Lille", "Europe")).toBe("/logos/clubs/france/lille.png");
    expect(c("Lillestrom")).toBe("/logos/clubs/norway/lillestrom.png");
    expect(c("FC Internazionale Milano", "Italy", "Inter")).toBe("/logos/clubs/italy/inter.png");
    expect(c("Celtic", "Écosse")).toBe("/logos/clubs/scotland/celtic.png");
    expect(c("Al Nassr", "Arabie saoudite")).toBe("/logos/clubs/saudi-arabia/al-nassr.png");
  });
  it("ne devine pas", () => {
    expect(c("Lyon-La Duchère", "France")).toBeNull();
    expect(c("Club inconnu FC", "France")).toBeNull();
    expect(c("Sparta")).toBeNull();
  });
});
