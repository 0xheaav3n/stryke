import { describe, expect, it } from "vitest";
import { betProfit, breakdown, capitalTimeline, pickRecord, summarize, type BetLike } from "./calc";

const d = (s: string) => new Date(s);
const bet = (o: Partial<BetLike>): BetLike => ({
  odds: 2,
  stake: 10,
  status: "PENDING",
  competition: "A",
  market: "1X2",
  agentId: null,
  placedAt: d("2026-01-01"),
  settledAt: null,
  ...o,
});

describe("betProfit", () => {
  it("gagné = mise × (cote − 1)", () => expect(betProfit(bet({ status: "WON", odds: 2.5, stake: 20 }))).toBe(30));
  it("perdu = −mise", () => expect(betProfit(bet({ status: "LOST", stake: 20 }))).toBe(-20));
  it("remboursé, annulé, en attente = 0", () => {
    for (const status of ["VOID", "CANCELLED", "PENDING"]) expect(betProfit(bet({ status }))).toBe(0);
  });
});

describe("freebet", () => {
  it("gagné = mise × (cote − 1), perdu = 0", () => {
    expect(betProfit(bet({ status: "WON", odds: 2.58, stake: 10, freebet: true }))).toBe(15.8);
    expect(betProfit(bet({ status: "LOST", stake: 10, freebet: true }))).toBe(0);
  });
  it("la mise offerte n'entre ni dans le montant misé ni dans l'engagé", () => {
    const s = summarize(100, [
      bet({ status: "WON", odds: 2.58, stake: 10, freebet: true }),
      bet({ status: "LOST", stake: 5, freebet: true }),
      bet({ status: "PENDING", stake: 7, freebet: true }),
      bet({ status: "LOST", stake: 4 }),
    ]);
    expect(s.profit).toBe(11.8);
    expect(s.currentCapital).toBe(111.8);
    expect(s.turnover).toBe(4);
    expect(s.pendingStake).toBe(0);
    expect(s.won).toBe(1);
    expect(s.lost).toBe(2);
  });
});

describe("summarize", () => {
  const bets = [
    bet({ status: "WON", odds: 2, stake: 10 }),
    bet({ status: "LOST", stake: 10 }),
    bet({ status: "LOST", stake: 5 }),
    bet({ status: "VOID", stake: 50 }),
    bet({ status: "CANCELLED", stake: 50 }),
    bet({ status: "PENDING", stake: 7 }),
  ];
  const s = summarize(1000, bets);
  it("capital, ROI, yield, réussite", () => {
    expect(s.profit).toBe(-5);
    expect(s.currentCapital).toBe(995);
    expect(s.roi).toBeCloseTo(-0.005);
    expect(s.turnover).toBe(25);
    expect(s.yield).toBeCloseTo(-0.2);
    expect(s.hitRate).toBeCloseTo(1 / 3);
    expect(s.pending).toBe(1);
    expect(s.pendingStake).toBe(7);
  });
  it("sans pari décidé : ratios nuls plutôt qu'inventés", () => {
    const e = summarize(1000, [bet({})]);
    expect(e.yield).toBeNull();
    expect(e.hitRate).toBeNull();
  });
});

describe("breakdown & timeline", () => {
  it("regroupe par marché et ignore les annulés", () => {
    const rows = breakdown(
      [bet({ status: "WON", market: "A" }), bet({ status: "LOST", market: "B" }), bet({ status: "CANCELLED", market: "C" })],
      (b) => b.market,
    );
    expect(rows.map((r) => r.key)).toEqual(["A", "B"]);
    expect(rows[0].yield).toBeCloseTo(1);
  });
  it("suit le capital dans l'ordre de règlement", () => {
    const pts = capitalTimeline(
      100,
      [bet({ status: "LOST", settledAt: d("2026-01-03") }), bet({ status: "WON", settledAt: d("2026-01-02") })],
      d("2026-01-01"),
    );
    expect(pts.map((p) => p.capital)).toEqual([100, 110, 100]);
  });
  it("un point par jour, à sa date, précédé du départ la veille", () => {
    const pts = capitalTimeline(
      100,
      [
        bet({ status: "WON", settledAt: d("2026-01-02T20:00:00Z") }),
        bet({ status: "LOST", settledAt: d("2026-01-02T22:30:00Z") }),
        bet({ status: "WON", settledAt: d("2026-01-05T21:00:00Z") }),
        bet({ status: "PENDING" }),
      ],
      d("2026-01-01"),
    );
    expect(pts.map((p) => [p.label, p.capital, p.bets])).toEqual([["Départ", 100, 0], ["2026-01-02", 100, 2], ["2026-01-05", 110, 1]]);
    // axe proportionnel : 3 jours entre le 2 et le 5
    expect((pts[2]!.t - pts[1]!.t) / 86400_000).toBe(3);
    expect((pts[1]!.t - pts[0]!.t) / 86400_000).toBe(1);
  });
  it("jour à Paris : un pari réglé à 23 h 30 (heure de Paris) reste sur sa journée", () => {
    const pts = capitalTimeline(100, [bet({ status: "WON", settledAt: d("2026-01-02T22:30:00Z") })], d("2026-01-01"));
    expect(pts[1]!.label).toBe("2026-01-02");
  });
  it("la date fournie (celle des matchs) prime sur la saisie du résultat", () => {
    const pts = capitalTimeline(100, [bet({ status: "WON", settledAt: d("2026-01-09T10:00:00Z") })], d("2026-01-01"), () => d("2026-01-03T21:00:00Z"));
    expect(pts[1]!.label).toBe("2026-01-03");
  });
});

describe("pickRecord", () => {
  it("compte chaque sélection d'un combiné, pas le combiné", () => {
    const r = pickRecord([
      { status: "LOST", legs: [{ status: "WON" }, { status: "WON" }, { status: "LOST" }] },
      { status: "WON", legs: [] },
      { status: "WON", legs: [{ status: "WON" }] },
      { status: "CANCELLED", legs: [{ status: "WON" }] },
      { status: "PENDING", legs: [{ status: "WON" }, { status: "PENDING" }] },
      { status: "VOID", legs: [{ status: "VOID" }] },
    ]);
    expect(r).toEqual({ right: 5, wrong: 1, rate: 5 / 6 });
  });
});
