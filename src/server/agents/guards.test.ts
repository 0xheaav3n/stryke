import { describe, expect, it } from "vitest";
import { flagUnverified } from "./guards";

describe("chiffres non vérifiés", () => {
  const brief = "C2 Lazio : p_marché 41 % ; p_modèle 52 % (écart +11 pts) ; EV +10,0 %";
  it("garde les chiffres du dossier (à un point près) et marque les autres", () => {
    expect(flagUnverified("41 % contre 52 %, écart 11 %, EV +10 %", brief)).toBe("41 % contre 52 %, écart 11 %, EV +10 %");
    expect(flagUnverified("variance historique de 27 %", brief)).toBe("variance historique de 27 % (chiffre non vérifié)");
  });
});
