import "server-only";
import { SourceError } from "../real/http";
import { EMPTY_BODIES, findFeedSign } from "./wire";

/**
 * Accès aux flux de données de Flashscore (ceux que le site lit lui-même), sans clé ni navigateur.
 * Le flux exige un en-tête « x-fsign » : sa valeur est publiée dans chaque page du site et n'a pas changé
 * depuis des années ; si elle est refusée, elle est relue une fois sur la page d'accueil.
 * D'après omkarcloud/flashscore-scraper (licence MIT, flashscore/fetch.py).
 */

const SITE = "https://www.flashscore.com";
const FEED = "https://global.flashscore.ninja/2/x/feed/";
const SOURCE = "Flashscore";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

let sign = process.env.FLASHSCORE_FEED_SIGN || "SW9D1eZo";
let signReadAt = 0;

export function flashscoreEnabled() {
  return (process.env.FLASHSCORE_STATS ?? "on").toLowerCase() !== "off";
}

async function get(url: string, headers: Record<string, string>) {
  try {
    return await fetch(url, { headers: { "user-agent": UA, "accept-language": "en-US,en;q=0.9", ...headers }, cache: "no-store", signal: AbortSignal.timeout(8_000) });
  } catch (e) {
    throw new SourceError(`${SOURCE} injoignable (${e instanceof Error ? e.message : "erreur réseau"}).`);
  }
}

/** Relit la signature sur la page d'accueil (au plus une fois par minute). Renvoie true si elle a changé. */
async function refreshSign(): Promise<boolean> {
  if (Date.now() - signReadAt < 60_000) return false;
  signReadAt = Date.now();
  const res = await get(`${SITE}/`, { accept: "text/html,application/xhtml+xml" });
  if (!res.ok) return false;
  const found = findFeedSign(await res.text());
  if (!found || found === sign) return false;
  sign = found;
  return true;
}

/** Corps brut d'un flux (ex. « f_1_0_0_en_1 », « df_st_1_<id> ») ; "" si la source n'a rien pour ce flux. */
export async function fetchFeed(name: string): Promise<string> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await get(FEED + name, { accept: "*/*", referer: `${SITE}/`, origin: SITE, "x-fsign": sign });
    if ((res.status === 401 || res.status === 403) && attempt === 0 && (await refreshSign())) continue;
    if (res.status === 401 || res.status === 403) throw new SourceError(`${SOURCE} refuse l'accès (HTTP ${res.status}).`);
    if (res.status === 404 || res.status === 204) return "";
    if (!res.ok) throw new SourceError(`${SOURCE} a répondu HTTP ${res.status}.`);
    const text = await res.text();
    if (/^\s*</.test(text)) throw new SourceError(`${SOURCE} a renvoyé une page au lieu des données.`);
    return EMPTY_BODIES.has(text.trim()) ? "" : text;
  }
  throw new SourceError(`${SOURCE} refuse l'accès.`);
}

/** Matchs de football d'un jour (décalage en jours par rapport à aujourd'hui, UTC ; Flashscore couvre ±7 jours). */
export const dayListFeed = (offset: number) => `f_1_${offset}_0_en_1`;
/** Statistiques d'un match (le numéro de sport y est ignoré par le serveur). */
export const statsFeed = (matchId: string) => `df_st_1_${matchId}`;
