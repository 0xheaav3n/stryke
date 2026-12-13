import { afterEach, describe, expect, it, vi } from "vitest";
import { createSessionToken, passwordMatches, verifySessionToken } from "./session";

describe("session", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("jeton valide, falsifié, expiré", () => {
    vi.stubEnv("APP_PASSWORD", "secret-test");
    vi.stubEnv("SESSION_SECRET", "");
    const t = createSessionToken(1_000);
    expect(verifySessionToken(t, 2_000)).toBe(true);
    const [exp] = t.split(".");
    expect(verifySessionToken(`${Number(exp) + 1}.${t.split(".")[1]}`, 2_000)).toBe(false);
    expect(verifySessionToken(t, Number(exp) + 1)).toBe(false);
    expect(verifySessionToken("n'importe.quoi", 2_000)).toBe(false);
  });
  it("changer le mot de passe invalide les sessions", () => {
    vi.stubEnv("APP_PASSWORD", "ancien");
    vi.stubEnv("SESSION_SECRET", "");
    const t = createSessionToken();
    vi.stubEnv("APP_PASSWORD", "nouveau");
    expect(verifySessionToken(t)).toBe(false);
  });
  it("sans APP_PASSWORD, le code intégré s'applique (et un code vide ou faux est refusé)", () => {
    vi.stubEnv("APP_PASSWORD", "");
    expect(passwordMatches("")).toBe(false);
    expect(passwordMatches("code-de-test")).toBe(false);
    expect(verifySessionToken(createSessionToken())).toBe(true);
  });
  it("comparaison du mot de passe", () => {
    vi.stubEnv("APP_PASSWORD", "code-de-test");
    expect(passwordMatches("code-de-test")).toBe(true);
    expect(passwordMatches("code-de-tes")).toBe(false);
  });
});

describe("passwordMatches · saisie au clavier", () => {
  it("ignore les espaces de début et de fin", async () => {
    const { passwordMatches } = await import("./session");
    const prev = process.env.APP_PASSWORD;
    process.env.APP_PASSWORD = "code-de-test";
    expect(passwordMatches(" code-de-test ")).toBe(true);
    expect(passwordMatches("Code-de-test")).toBe(false);
    process.env.APP_PASSWORD = prev;
  });
});

describe("APP_PASSWORD saisi avec guillemets", () => {
  it("les guillemets autour de la valeur sont ignorés", () => {
    vi.stubEnv("APP_PASSWORD", '"code-de-test"');
    expect(passwordMatches("code-de-test")).toBe(true);
    vi.unstubAllEnvs();
  });
});
