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

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Accepte le jeton dérivé (fonction Netlify) ou CRON_SECRET : secret choisi par l'utilisateur, envoyé
 * par les tâches planifiées Vercel ou par un service de rappel externe (en-tête Authorization: Bearer …).
 */
export function isCronRequest(req: Request) {
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!got) return false;
  const secret = process.env.CRON_SECRET?.trim();
  if (secret && secret.length >= 16 && same(got, secret)) return true;
  const derived = cronToken();
  return Boolean(derived && same(got, derived));
}
