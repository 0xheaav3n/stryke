import { describe, expect, it } from "vitest";
import { AnalystOutput, checkAnalysis, minOdds, numbersIn, pickProno, playRefusal, pronoRefusal, pronoStake, ticketOf, unknownNumbers } from "./analyst-core";
import type { Candidate } from "./quant-engine";

const cand = (ref: string, matchRef: string, pFinal: number, odds: number, extra: Partial<Candidate> = {}): Candidate => ({
  ref,
  matchRef,
  matchId: `id-${matchRef}`,
  matchLabel: `Lens – Brest`,
  competition: "Ligue 1",
  market: "1X2",
  selection: "1",
  odds,
  bookmaker: "Winamax",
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

const C = [
  cand("C1", "M1", 0.58, 1.8, { pMarket: 0.56, pModel: 0.64 }), // +4,4 %, modèle plus optimiste : jouable
  cand("C2", "M1", 0.66, 1.45, { pMarket: 0.64, pModel: 0.72 }), // -4,3 % : prix insuffisant
  cand("C3", "M2", 0.6, 1.9, { bookmaker: "William Hill (UK)" }),
  cand("C4", "M2", 0.6, 1.9, { pModel: null }),
  cand("C5", "M2", 0.6, 1.9, { pModel: 0.8, pMarket: 0.55 }),
];
const ctx = {
  labels: { M1: "Lens – Brest", M2: "Nice – Lyon" },
  header: "DOSSIER",
  sections: { M1: "[M1] Lens 3e, 32 pts ; cote 1,80 ; chance 58 %", M2: "[M2] Nice 7e, 25 pts" },
};

describe("playRefusal", () => {
  it("n'accepte qu'un pari français, récent, avec modèle, écart borné et espérance positive", () => {
    expect(playRefusal(C[0]!)).toBeNull();
    expect(playRefusal(C[1]!)).toMatch(/prix insuffisant/);
    expect(playRefusal(C[2]!)).toMatch(/non jouable en France/);
    expect(playRefusal(C[3]!)).toMatch(/modèle/);
    expect(playRefusal(C[4]!)).toMatch(/écart de 25 points/);
    expect(playRefusal({ ...C[0]!, fresh: false })).toMatch(/ancienne/);
  });
  it("refuse un avantage qui ne vient que de la meilleure cote, sans l'accord du modèle", () => {
    expect(playRefusal(cand("C9", "M1", 0.5, 2.1, { pMarket: 0.51, pModel: 0.47 }))).toMatch(/ne voit pas ce pari plus probable/);
  });
  it("refuse une espérance positive mais sous 3 %", () => {
    expect(playRefusal(cand("C9", "M1", 0.5, 2.04, { pMarket: 0.49, pModel: 0.53 }))).toMatch(/prix insuffisant/);
  });
  it("cote minimale = inverse de la probabilité, arrondie au-dessus", () => {
    // cote sous laquelle l'avance passe sous 3 %
    expect(minOdds(0.58)).toBe(1.78);
    expect(minOdds(0.5)).toBe(2.06);
  });
});

describe("chiffres du texte", () => {
  it("normalise les nombres", () => {
    expect(numbersIn("cote 1.80, 58 % et 1,8")).toEqual(["1,8", "58", "1,8"]);
  });
  it("repère les chiffres absents du dossier, tolère 0 à 3", () => {
    expect(unknownNumbers("Lens 3e avec 32 points, 2 buts", "Lens 3e, 32 pts")).toEqual([]);
    expect(unknownNumbers("Lens a gagné 7 de ses 9 matchs", "Lens 3e, 32 pts")).toEqual(["7", "9"]);
  });
});

describe("checkAnalysis", () => {
  it("publie un JOUER cohérent et bloque les incohérences", () => {
    const out = AnalystOutput.parse({
      resume: "Une seule bonne affaire (C1).",
      matchs: [
        { ref: "M1", verdict: "JOUER", titre: "Jouer Lens", contexte: "Lens 3e avec 32 pts.", contradiction: "Brest prend des points, 32 pts pour Lens seulement.", prix: "58 % contre une cote de 1,80.", pari: "C1", conclusion: "On joue M1." },
        { ref: "M2", verdict: "JOUER", titre: "Jouer Nice", contexte: "Nice a gagné 8 matchs.", pari: "C3" },
      ],
    });
    const r = checkAnalysis(out, C, ["M1", "M2"], ctx);
    expect(r.resume).toBe("Une seule bonne affaire.");
    expect(r.matches[0]!.conclusion).toBe("On joue Lens – Brest.");
    expect(r.issues.filter((i) => i.ref === "M1")).toEqual([]);
    const m2 = r.issues.filter((i) => i.ref === "M2").map((i) => i.problem);
    expect(m2.some((p) => /non jouable/.test(p))).toBe(true);
    expect(m2.some((p) => /absent du dossier : 8/.test(p))).toBe(true);
    expect(ticketOf(r.matches, new Set(["M2"])).map((c) => c.ref)).toEqual(["C1"]);
  });
  it("signale un match non analysé et un ATTENDRE sans information décisive", () => {
    const out = AnalystOutput.parse({ matchs: [{ ref: "M1", verdict: "ATTENDRE", titre: "Attendre" }] });
    const r = checkAnalysis(out, C, ["M1", "M2"], ctx);
    expect(r.issues.filter((i) => !i.soft).map((i) => `${i.ref} ${i.problem}`)).toEqual(["M1 verdict ATTENDRE sans l'information qui décidera", "M2 match non analysé"]);
    expect(ticketOf(r.matches, new Set())).toEqual([]);
    expect(r.issues.some((i) => i.soft && /contradiction sans argument/.test(i.problem))).toBe(true);
  });
});

describe("prono du match", () => {
  it("toujours un prono quand une cote française exploitable existe, même sans valeur", () => {
    const home = cand("P1", "M1", 0.52, 1.85, { pMarket: 0.51, pModel: 0.55 }); // −3,8 % : pas de valeur
    const draw = cand("P2", "M1", 0.26, 3.4, { selection: "X", pMarket: 0.26, pModel: 0.25 });
    expect(playRefusal(home)).not.toBeNull();
    expect(pickProno([home, draw])?.ref).toBe("P1");
  });
  it("préfère le pari de valeur quand il existe", () => {
    expect(pickProno([cand("P1", "M1", 0.52, 1.85, { pMarket: 0.51, pModel: 0.55 }), C[0]!])?.ref).toBe("C1");
  });
  it("écarte un résultat contredit par le modèle, les cotes extrêmes et le buteur", () => {
    expect(pronoRefusal(cand("P3", "M1", 0.55, 1.75, { pMarket: 0.6, pModel: 0.5 }))).toMatch(/contredit/);
    expect(pronoRefusal(cand("P4", "M1", 0.85, 1.12))).toMatch(/cote hors/);
    expect(pronoRefusal(cand("P5", "M1", 0.45, 2.1, { market: "Buteur", selection: "X" }))).toMatch(/buteur/);
    expect(pickProno([cand("P3", "M1", 0.55, 1.75, { pMarket: 0.6, pModel: 0.5 })])).toBeNull();
  });
  it("mise réduite fixe : 0,5 % du capital", () => {
    expect(pronoStake(1000)).toBe(5);
  });
});
