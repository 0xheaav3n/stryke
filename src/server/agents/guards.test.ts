import { describe, expect, it } from "vitest";
import { flagUnverified, grounded } from "./guards";

describe("chiffres non vérifiés", () => {
  const brief = "C2 Lazio : p_marché 41 % ; p_modèle 52 % (écart +11 pts) ; EV +10,0 %";
  it("garde les chiffres du dossier (à un point près) et marque les autres", () => {
    expect(flagUnverified("41 % contre 52 %, écart 11 %, EV +10 %", brief)).toBe("41 % contre 52 %, écart 11 %, EV +10 %");
    expect(flagUnverified("variance historique de 27 %", brief)).toBe("variance historique de 27 % (chiffre non vérifié)");
  });
});

describe("preuve du Contrarian", () => {
  const brief = "Lazio : 5 derniers matchs V V N N V ; 31 buts marqués, 12 encaissés. Cote 2,20 (Winamax).";
  it("accepte un chiffre présent dans le dossier ou une actualité citée", () => {
    expect(grounded("La Lazio a encaissé 12 buts seulement", brief, [])).toBe(true);
    expect(grounded("Immobile forfait (N3)", brief, ["N3"])).toBe(true);
  });
  it("refuse un argument sans appui", () => {
    expect(grounded("Le match sent le piège", brief, [])).toBe(false);
    expect(grounded("variance de 27 % sur les buts", brief, [])).toBe(false);
    expect(grounded("Blessure annoncée (N9)", brief, ["N3"])).toBe(false);
    expect(grounded("1 seul nul", brief, [])).toBe(false);
  });
});

describe("preuve du Contrarian : arrondis et citations", () => {
  const brief = "Cardiff : 1,90 encaissés par match ; C11 joueur absent du classement des buteurs de la saison.";
  it("tolère l'arrondi et la citation littérale", () => {
    expect(grounded("1,9 buts encaissés par match", brief, [])).toBe(true);
    expect(grounded("Joueur absent du classement des buteurs de la saison.", brief, [])).toBe(true);
    expect(grounded("2,4 buts encaissés", brief, [])).toBe(false);
  });
});
