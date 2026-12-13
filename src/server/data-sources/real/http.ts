import "server-only";

/** Erreur réseau ou API, avec un message lisible pour l'interface (jamais la clé). */
export class SourceError extends Error {}

/**
 * GET JSON avec délai maximal et une seule relance sur 429 (limite de débit),
 * en respectant le délai indiqué par l'API.
 */
export async function getJson<T>(url: string, init: { headers?: Record<string, string>; source: string; retryAfterHeader?: string }): Promise<{ data: T; headers: Headers }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, { headers: init.headers, cache: "no-store", signal: AbortSignal.timeout(20_000) });
    } catch (e) {
      throw new SourceError(`${init.source} injoignable (${e instanceof Error ? e.message : "erreur réseau"}).`);
    }
    if (res.status === 429 && attempt === 0) {
      const wait = Number(res.headers.get(init.retryAfterHeader ?? "retry-after") ?? 10);
      await new Promise((r) => setTimeout(r, Math.min(65, Math.max(1, wait)) * 1000));
      continue;
    }
    if (res.status === 401 || res.status === 403) throw new SourceError(`${init.source} refuse l'accès (clé absente, invalide ou offre insuffisante).`);
    if (!res.ok) throw new SourceError(`${init.source} a répondu HTTP ${res.status}.`);
    return { data: (await res.json()) as T, headers: res.headers };
  }
  throw new SourceError(`${init.source} : limite de requêtes atteinte, réessayez dans une minute.`);
}
