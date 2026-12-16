import { describe, expect, it } from "vitest";
import { analysedScanRow, computeScanRow, formatRange, probRange, rankScan } from "./day-scan";
import type { ReportBet, ReportMatchV2 } from "./analyst-report";
import type { Candidate } from "./quant-engine";

const now = new Date("2026-12-17T12:00:00Z");
const later = new Date("2026-12-17T20:00:00Z");

const cand = (pFinal: number, odds: number, extra: Partial<Candidate> = {}): Candidate => ({
  ref: "C1",
  matchRef: "M1",
  matchId: "m1",
  matchLabel: "Benfica – Braga",
  competition: "Liga Portugal",
  market: "1X2",
  selection: "1",
  odds,
  bookmaker: "Betclic",
  winamax: null,
  books: 5,
  pMarket: pFinal,
  pModel: pFinal,
  pFinal,
  ev: pFinal * odds - 1,
  value: false,
  fresh: true,
  margin: 0.05,
  ...extra,
});
const toBet = (c: Candidate): ReportBet => ({
  ref: c.ref,
  label: `${c.market} ${c.selection}`,
  market: c.market,
  selection: c.selection,
  odds: c.odds,
  bookmaker: c.bookmaker,
  fr: true,
  fetchedAt: null,
  p: c.pFinal,
  pMarket: c.pMarket,
  pModel: c.pModel,
  ev: c.ev,
  minOdds: 0,
  refusal: null,
});
const scheduled = { status: "SCHEDULED", kickoff: later };

describe("scan du jour", () => {
  it("un match commencé n'est jamais proposé avant-match", () => {
    const r = computeScanRow({ status: "LIVE", kickoff: now }, [cand(0.6, 1.9, { pMarket: 0.56, pModel: 0.66 })], now, toBet);
    expect(r.verdict).toBe("EN_COURS");
    expect(r.angle).toBeNull();
    expect(computeScanRow({ status: "SCHEDULED", kickoff: new Date(now.getTime() + 60_000) }, [], now, toBet).verdict).toBe("EN_COURS");
  });
  it("donnée indisponible : marquée comme telle", () => {
    const r = computeScanRow(scheduled, [], now, toBet);
    expect(r.verdict).toBe("PASSER");
    expect(r.reason).toMatch(/indisponibles/);
    expect(computeScanRow(scheduled, [cand(0.6, 1.9, { bookmaker: "Bet365 (UK)" })], now, toBet).reason).toMatch(/britanniques/);
  });
  it("PASSER avec sa raison et son angle, sans mise", () => {
    const r = computeScanRow(scheduled, [cand(0.52, 1.85, { pMarket: 0.53, pModel: 0.5 })], now, toBet);
    expect(r.verdict).toBe("PASSER");
    expect(r.angle?.odds).toBe(1.85);
    expect(r.reason).toMatch(/^Pas de pari : /);
    expect(r.stake).toBeNull();
  });
  it("une avance de prix est à vérifier, jamais misée sans l'analyste", () => {
    const r = computeScanRow(scheduled, [cand(0.58, 1.8, { pMarket: 0.56, pModel: 0.64 })], now, toBet);
    expect(r.verdict).toBe("A_VERIFIER");
    expect(r.stake).toBeNull();
  });
  it("verdict de l'analyste repris tel quel", () => {
    const rep = { verdict: "ATTENDRE", attente: "la composition officielle", kickoff: later.toISOString(), pick: null, prono: null, stake: null, conclusion: "", titre: "" } as unknown as ReportMatchV2;
    const r = analysedScanRow(rep, now);
    expect(r.verdict).toBe("ATTENDRE");
    expect(r.reason).toBe("À attendre : la composition officielle.");
  });
  it("fourchette : jamais une fausse précision", () => {
    expect(formatRange(probRange({ p: 0.55, pMarket: 0.52, pModel: 0.6 }))).toBe("52 à 60 %");
    expect(formatRange(probRange({ p: 0.5, pMarket: 0.5, pModel: null }))).toBe("48 à 52 %");
  });
  it("classement : à jouer, puis à vérifier, puis les passes par confiance, puis les matchs commencés", () => {
    const row = (verdict: "JOUER" | "A_VERIFIER" | "PASSER" | "EN_COURS", p: number | null, k = "2026-12-17T20:00:00Z") => ({
      verdict,
      angle: p === null ? null : toBet(cand(p, 2)),
      reason: "",
      stake: verdict === "JOUER" ? 10 : null,
      analysed: false,
      kickoff: k,
    });
    const out = rankScan([row("EN_COURS", null), row("PASSER", 0.4), row("PASSER", null), row("PASSER", 0.6), row("A_VERIFIER", 0.5), row("JOUER", 0.55)]);
    expect(out.map((r) => `${r.verdict}${r.angle ? r.angle.p : ""}`)).toEqual(["JOUER0.55", "A_VERIFIER0.5", "PASSER0.6", "PASSER0.4", "PASSER", "EN_COURS"]);
  });
});
