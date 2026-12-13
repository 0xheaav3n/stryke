/**
 * Session par cookie signé (HMAC-SHA256). Aucun mot de passe n'est stocké côté navigateur :
 * le cookie ne contient qu'une date d'expiration et sa signature.
 * Clé de signature : SESSION_SECRET si défini, sinon dérivée du code d'accès
 * (changer le code déconnecte donc tous les appareils).
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "stryke_session";
export const SESSION_DAYS = 30;

/**
 * Code d'accès intégré, utilisé quand APP_PASSWORD n'est pas défini : seule son empreinte SHA-256 figure
 * dans le code (jamais le code en clair). APP_PASSWORD, s'il est défini, le remplace.
 */
const BUILTIN_PASSWORD_SHA256 = "4c7abd0ce53385eaec112b7971754755d28f1b7baa932f59ccc3a1b21f6b68e8";

const sha256 = (s: string) => createHash("sha256").update(s).digest();

/** Empreinte du code d'accès en vigueur. */
function passwordHash() {
  // Guillemets retirés : copiés depuis un fichier .env, ils se retrouvent souvent dans la valeur (ex. réglages Netlify).
  const custom = (process.env.APP_PASSWORD ?? "").trim().replace(/^(["'])(.*)\1$/, "$2").trim();
  return custom ? sha256(custom) : Buffer.from(BUILTIN_PASSWORD_SHA256, "hex");
}

function key() {
  const secret = process.env.SESSION_SECRET || `stryke-session|${passwordHash().toString("hex")}`;
  return sha256(secret);
}

const sign = (payload: string) => createHmac("sha256", key()).update(payload).digest("base64url");

export function createSessionToken(now = Date.now()) {
  const payload = String(now + SESSION_DAYS * 86_400_000);
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token: string | undefined | null, now = Date.now()): boolean {
  if (!token) return false;
  const [payload, sig] = token.split(".");
  if (!payload || !sig || !/^\d+$/.test(payload)) return false;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return false;
  return Number(payload) > now;
}

/** Comparaison à temps constant (empreintes de même longueur). */
export function passwordMatches(input: string) {
  // Espaces de début/fin ignorés (clavier iPhone, copier-coller, gestionnaire de mots de passe).
  const a = sha256(input.trim());
  const b = passwordHash();
  return timingSafeEqual(a, b);
}
