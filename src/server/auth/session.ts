/**
 * Session par cookie signé (HMAC-SHA256). Aucun mot de passe n'est stocké côté navigateur :
 * le cookie ne contient qu'une date d'expiration et sa signature.
 * Clé de signature : SESSION_SECRET si défini, sinon dérivée de APP_PASSWORD
 * (changer le mot de passe déconnecte donc tous les appareils).
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "stryke_session";
export const SESSION_DAYS = 30;

export const authConfigured = () => (process.env.APP_PASSWORD ?? "").length > 0;

function key() {
  const secret = process.env.SESSION_SECRET || `stryke-session|${process.env.APP_PASSWORD ?? ""}`;
  return createHash("sha256").update(secret).digest();
}

const sign = (payload: string) => createHmac("sha256", key()).update(payload).digest("base64url");

export function createSessionToken(now = Date.now()) {
  const payload = String(now + SESSION_DAYS * 86_400_000);
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token: string | undefined | null, now = Date.now()): boolean {
  if (!token || !authConfigured()) return false;
  const [payload, sig] = token.split(".");
  if (!payload || !sig || !/^\d+$/.test(payload)) return false;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return false;
  return Number(payload) > now;
}

/** Comparaison à temps constant (empreintes de même longueur). */
export function passwordMatches(input: string) {
  if (!authConfigured()) return false;
  const a = createHash("sha256").update(input).digest();
  const b = createHash("sha256").update(process.env.APP_PASSWORD!).digest();
  return timingSafeEqual(a, b);
}
