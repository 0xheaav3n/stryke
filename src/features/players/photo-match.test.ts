import { describe, expect, it } from "vitest";
import { photoSize, pickPhoto, sameClub } from "./photo-match";

const P = (strPlayer: string, strTeam: string, extra: object = {}) => ({ strPlayer, strTeam, strSport: "Soccer", strCutout: `https://r2.thesportsdb.com/images/media/player/cutout/${strTeam}.png`, ...extra });

describe("photos des joueurs", () => {
  it("prend le seul joueur de foot au même nom, sans accents", () => {
    expect(pickPhoto([P("Kylian Mbappé", "Real Madrid")], "Kylian Mbappe", "Real Madrid")).toContain("Real Madrid");
    expect(pickPhoto([P("Kylian Mbappé", "Real Madrid", { strSport: "Basketball" })], "Kylian Mbappé", null)).toBeNull();
  });
  it("départage les homonymes par le club, sinon rien", () => {
    const two = [P("Rodri", "Manchester City"), P("Rodri", "Real Betis")];
    expect(pickPhoto(two, "Rodri", "Manchester City FC")).toContain("Manchester City");
    expect(pickPhoto(two, "Rodri", null)).toBeNull();
    expect(pickPhoto([P("Pedro", "Chelsea")], "Pedri", "Barcelona")).toBeNull();
  });
  it("clubs et tailles", () => {
    expect(sameClub("Racing de Santander", "Racing Santander")).toBe(true);
    expect(sameClub("Real Madrid", "Real Betis")).toBe(false);
    expect(photoSize("https://r2.thesportsdb.com/images/media/player/cutout/a.png", "tiny")).toBe("https://r2.thesportsdb.com/images/media/player/cutout/a.png/tiny");
  });
});
