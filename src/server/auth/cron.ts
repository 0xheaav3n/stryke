import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Jeton de la tâche planifiée (fonction Netlify) : dérivé d'un secret déjà présent côté serveur,
 * jamais exposé au navigateur. La fonction planifiée calcule le même jeton (netlify/functions/auto-refresh.mts).
 */
export function cronToken(): string | null {
  const base = [process.env.SESSION_SECRET, process.env.TURSO_AUTH_TOKEN, process.env.FOOTBALL_DATA_TOKEN].map((v) => v?.trim()).find(Boolean);
  return base ? createHash("sha256").update(`stryke-cron|${base}`).digest("hex") : null;
}

export function isCronRequest(req: Request) {
  const expected = cronToken();
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!expected || got.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}
