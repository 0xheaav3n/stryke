import { describe, expect, it } from "vitest";
import { scanMatch, settlePick, type ScanGame } from "./scan";

let day = 0;
/** match de `team` : [buts pour, buts contre], à domicile ou à l'extérieur */
const g = (team: string, venue: "H" | "A", gf: number, ga: number): ScanGame => {
  day++;
  const kickoff = new Date(Date.UTC(2026, 11, 1) - day * 86400_000);
  return venue === "H" ? { kickoff, homeTeamId: team, awayTeamId: `x${day}`, homeScore: gf, awayScore: ga } : { kickoff, homeTeamId: `x${day}`, awayTeamId: team, homeScore: ga, awayScore: gf };
};

describe("scanMatch", () => {
  it("Juventus – Monza : attaque à domicile contre défense qui prend l'eau → Juventus 2 buts ou +", () => {
    const juv = [g("juv", "H", 4, 0), g("juv", "H", 4, 0), g("juv", "H", 2, 0), g("juv", "H", 1, 1), g("juv", "H", 2, 1), g("juv", "H", 0, 1), g("juv", "H", 2, 0)];
    const mon = [g("mon", "A", 0, 4), g("mon", "A", 1, 2), g("mon", "A", 1, 3), g("mon", "A", 0, 2), g("mon", "A", 2, 2), g("mon", "A", 1, 4), g("mon", "A", 0, 3)];
    const r = scanMatch({ matchId: "m", home: { id: "juv", name: "Juventus" }, away: { id: "mon", name: "Monza" }, homeGames: juv, awayGames: mon, odds: [] })!;
    expect(r.pick.label).toBe("Juventus 2 buts ou +");
    expect(r.headline).toEqual({ value: "15", context: "Juventus à domicile", label: "buts marqués en 7 matchs" });
    expect(r.lines).toContain("Monza · 20 encaissés en 7 dépl.");
    expect(r.pick.odds).toBeNull(); // pas de cote « 2 buts ou + » chez nos bookmakers : rien d'inventé
  });

  it("Hull – Tottenham : invaincu à domicile, favori qui gagne peu dehors → Hull ne perd pas, à contre-courant", () => {
    const hull = [g("hul", "H", 2, 1), g("hul", "H", 1, 1), g("hul", "H", 2, 0), g("hul", "H", 1, 1), g("hul", "H", 3, 2), g("hul", "H", 0, 0), g("hul", "H", 1, 1)];
    const spurs = [g("tot", "A", 1, 1), g("tot", "A", 0, 1), g("tot", "A", 2, 1), g("tot", "A", 0, 2), g("tot", "A", 1, 1), g("tot", "A", 1, 0), g("tot", "A", 0, 0)];
    const odds = [
      { market: "1X2", selection: "1", price: 3.6, bookmaker: "B" },
      { market: "1X2", selection: "X", price: 3.5, bookmaker: "B" },
      { market: "1X2", selection: "2", price: 2.0, bookmaker: "B" },
      { market: "Double chance", selection: "1X", price: 1.8, bookmaker: "Sky Bet (UK)" },
    ];
    const r = scanMatch({ matchId: "m", home: { id: "hul", name: "Hull" }, away: { id: "tot", name: "Tottenham" }, homeGames: hull, awayGames: spurs, odds })!;
    expect(r.pick.label).toBe("Hull ne perd pas");
    expect(r.pick.contrarian).toBe(true);
    expect(r.headline).toEqual({ value: "0", context: "Hull à domicile", label: "défaite en 7 matchs" });
    expect(r.pick.odds).toBe(1.8);
  });

  it("série de victoires mise en avant pour une victoire nette", () => {
    const ben = [g("ben", "H", 3, 0), g("ben", "A", 2, 0), g("ben", "H", 2, 1), g("ben", "A", 1, 0), g("ben", "H", 4, 1), g("ben", "H", 2, 0), g("ben", "H", 1, 1), g("ben", "H", 3, 1)];
    const bra = [g("bra", "A", 0, 2), g("bra", "A", 1, 1), g("bra", "A", 0, 1), g("bra", "A", 2, 1), g("bra", "A", 0, 3), g("bra", "A", 1, 2), g("bra", "A", 2, 0)];
    const r = scanMatch({ matchId: "m", home: { id: "ben", name: "Benfica" }, away: { id: "bra", name: "Braga" }, homeGames: ben, awayGames: bra, odds: [] })!;
    expect(r.pick.label).toBe("Victoire de Benfica");
    expect(r.headline).toEqual({ value: "6", context: "Benfica", label: "victoires de suite" });
  });

  it("met en avant le côté qui porte l'avis : Celta ne perd pas, car Espanyol gagne peu chez lui", () => {
    const esp = [g("esp", "H", 0, 1), g("esp", "H", 1, 1), g("esp", "H", 2, 1), g("esp", "H", 1, 2), g("esp", "H", 0, 0), g("esp", "H", 2, 2), g("esp", "H", 0, 1)];
    const cel = [g("cel", "A", 1, 1), g("cel", "A", 0, 1), g("cel", "A", 2, 2), g("cel", "A", 1, 0), g("cel", "A", 1, 2), g("cel", "A", 3, 1), g("cel", "A", 0, 2)];
    const r = scanMatch({ matchId: "m", home: { id: "esp", name: "Espanyol" }, away: { id: "cel", name: "Celta" }, homeGames: esp, awayGames: cel, odds: [] })!;
    expect(r.pick.label).toBe("Celta ne perd pas");
    expect(r.headline).toEqual({ value: "1", context: "Espanyol à domicile", label: "victoire en 7 matchs" });
    expect(r.lines.join(" ")).not.toContain("victoire à domicile");
  });

  it("pas d'avis sans assez de matchs ou sans signal net", () => {
    const few = [g("a", "H", 1, 0), g("a", "H", 1, 0)];
    expect(scanMatch({ matchId: "m", home: { id: "a", name: "A" }, away: { id: "b", name: "B" }, homeGames: few, awayGames: few, odds: [] })).toBeNull();
    const mixed = (t: string, v: "H" | "A") => [g(t, v, 1, 0), g(t, v, 0, 1), g(t, v, 1, 1), g(t, v, 2, 3), g(t, v, 0, 0), g(t, v, 1, 2), g(t, v, 2, 1)];
    expect(scanMatch({ matchId: "m", home: { id: "a", name: "A" }, away: { id: "b", name: "B" }, homeGames: mixed("a", "H"), awayGames: mixed("b", "A"), odds: [] })).toBeNull();
  });

  it("règle l'avis d'après le score final", () => {
    expect(settlePick("HOME_2PLUS", 2, 0)).toBe("WON");
    expect(settlePick("HOME_NOT_LOSE", 1, 1)).toBe("WON");
    expect(settlePick("AWAY_WIN", 1, 1)).toBe("LOST");
    expect(settlePick("UNDER_2_5", null, null)).toBeNull();
  });
});
