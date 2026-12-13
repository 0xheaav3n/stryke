import { createHash } from "node:crypto";

/**
 * Fonction planifiée Netlify : toutes les 5 minutes, demande au site de mettre ses données à jour
 * (scores du jour, calendrier, classements, cotes), même quand personne n'a l'application ouverte.
 * Le jeton est dérivé d'un secret déjà présent dans les variables d'environnement du site.
 */
const autoRefresh = async () => {
  const base = [process.env.SESSION_SECRET, process.env.TURSO_AUTH_TOKEN, process.env.FOOTBALL_DATA_TOKEN].map((v) => v?.trim()).find(Boolean);
  const site = process.env.URL;
  if (!base || !site) return new Response("configuration incomplète", { status: 500 });
  const token = createHash("sha256").update(`stryke-cron|${base}`).digest("hex");
  const res = await fetch(`${site}/api/cron/refresh`, { method: "POST", headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(28_000) });
  const body = await res.text();
  console.log(`auto-refresh ${res.status} ${body.slice(0, 300)}`);
  return new Response(null, { status: 204 });
};

export default autoRefresh;

export const config = { schedule: "*/5 * * * *" };
