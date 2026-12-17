import { describe, expect, it } from "vitest";
import { ODDS_FLOOR, checkTable, fallbackPick, menuOf, priceOf } from "./table-core";
import type { Candidate } from "./quant-engine";

const cand = (ref: string, matchRef: string, pFinal: number, odds: number, extra: Partial<Candidate> = {}): Candidate => ({
  ref,
  matchRef,
  matchId: `id-${matchRef}`,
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

describe("table des consultants", () => {
  it("menu : cotes françaises au-dessus du plancher, un pari par marché d'abord", () => {
    const menu = menuOf(
      [
        cand("C1", "M1", 0.9, 1.08), // cote ridicule
        cand("C2", "M1", 0.6, 1.6),
        cand("C3", "M1", 0.25, 3.9, { selection: "2" }),
        cand("C4", "M1", 0.55, 1.7, { market: "Plus/Moins 2,5", selection: "Plus de 2,5" }),
        cand("C5", "M1", 0.7, 1.4, { bookmaker: "Bet365 (UK)" }),
        cand("C6", "M2", 0.6, 1.6),
      ],
      "M1",
    );
    expect(menu.map((c) => c.ref)).toEqual(["C2", "C4", "C3"]);
    expect(menu.every((c) => c.odds >= ODDS_FLOOR)).toBe(true);
  });
  it("prix : il informe sans trancher", () => {
    expect(priceOf({ odds: 2.05, pFinal: 0.55 }).tag).toBe("bonne");
    expect(priceOf({ odds: 1.85, pFinal: 0.53 }).tag).toBe("juste");
    const low = priceOf({ odds: 1.5, pFinal: 0.6 });
    expect(low.tag).toBe("basse");
    expect(low.text).toMatch(/À toi de juger/);
  });
  it("repli : le plus probable à une cote raisonnable", () => {
    expect(fallbackPick([cand("C1", "M1", 0.8, 1.22), cand("C2", "M1", 0.6, 1.6), cand("C3", "M1", 0.3, 3.2)])?.ref).toBe("C2");
  });
  it("contrôle : pari du bon match, codes en clair, phrase au chiffre inventé retirée", () => {
    const menus = new Map([
      ["M1", [cand("C2", "M1", 0.6, 1.6)]],
      ["M2", [cand("C7", "M2", 0.5, 2, { matchLabel: "Lens – Brest" })]],
    ]);
    const out = checkTable(
      {
        matchs: [
          { ref: "M1", pari: "C2", autres: [], confiance: "forte", scout: "Benfica a gagné ses 5 derniers matchs à domicile.", atlas: "Benfica marque 2,4 buts par match.", ghost: "Braga reste dangereux en contre (C2).", oracle: "On suit Benfica." },
          { ref: "M2", pari: "C2", autres: [], confiance: "énorme", scout: "", atlas: "", ghost: "", oracle: "Match ouvert." },
        ],
      },
      menus,
      { labels: { M1: "Benfica – Braga", M2: "Lens – Brest" }, sections: { M1: "Benfica : 5 victoires à domicile", M2: "" } },
    );
    expect(out[0]!.pick?.ref).toBe("C2");
    expect(out[0]!.dropped).toBe(1); // 2,4 absent du dossier
    expect(out[0]!.voices.map((v) => v.id)).toEqual(["SCOUT", "CONTRARIAN", "CHAIRMAN"]);
    expect(out[0]!.voices[1]!.text).not.toMatch(/C2/);
    expect(out[1]!.pick).toBeNull(); // pari d'un autre match
    expect(out[1]!.confiance).toBe("moyenne");
  });
});
