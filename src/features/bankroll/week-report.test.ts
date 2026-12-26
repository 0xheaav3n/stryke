import { describe, expect, it } from "vitest";
import { lastWeekMonday, mondayOf, weekReport } from "./week-report";

const B = (id: string, market: string, status: string, profit: number, at: string, kind = "SINGLE") => ({ id, kind, market, label: id, odds: 2, stake: 10, status, profit, at: new Date(at) });

describe("bilan de la semaine", () => {
  it("lundi de la semaine, heure de Paris", () => {
    expect(mondayOf(new Date("2026-12-26T12:00:00Z"))).toBe("2026-12-21");
    expect(mondayOf(new Date("2026-12-27T23:30:00Z"))).toBe("2026-12-28"); // lundi 00:30 à Paris
    expect(lastWeekMonday(new Date("2026-12-28T08:00:00Z"))).toBe("2026-12-21");
  });
  it("mes paris, le Lab, le meilleur pari, jour par jour, à retenir", () => {
    const r = weekReport(
      [B("a", "Plus/Moins 2.5 buts", "WON", 9, "2026-12-21T20:00:00Z"), B("b", "1X2", "LOST", -10, "2026-12-22T20:00:00Z"), B("c", "x", "WON", 43.1, "2026-12-26T20:00:00Z", "COMBO"), B("d", "1X2", "WON", 5, "2026-12-29T20:00:00Z"), B("e", "1X2", "PENDING", 0, "2026-12-23T20:00:00Z")],
      [{ market: "1X2", odds: 2, result: "WON", createdAt: new Date("2026-12-22T10:00:00Z") }, { market: "1X2", odds: 2, result: "LOST", createdAt: new Date("2026-12-23T10:00:00Z") }],
      "2026-12-21",
    );
    expect(r.me).toMatchObject({ n: 3, won: 2, profit: 42.1 });
    expect(r.me.roi).toBeCloseTo(42.1 / 30, 5);
    expect(r.lab).toMatchObject({ n: 2, won: 1 });
    expect(r.best?.id).toBe("c");
    expect(r.perDay.map((d) => d.profit)).toEqual([9, -10, 0, 0, 0, 43.1, 0]);
    expect(r.notes).toEqual(["Combinés : 1/1 gagnés, +43,10 €.", "Paris « résultat » : −10,00 €, à surveiller."]);
  });
});
