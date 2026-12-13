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
  it("sans mot de passe configuré, personne n'entre", () => {
    vi.stubEnv("APP_PASSWORD", "");
    expect(passwordMatches("")).toBe(false);
    expect(verifySessionToken(createSessionToken())).toBe(false);
  });
  it("comparaison du mot de passe", () => {
    vi.stubEnv("APP_PASSWORD", "code-de-test");
    expect(passwordMatches("code-de-test")).toBe(true);
    expect(passwordMatches("code-de-tes")).toBe(false);
  });
});
