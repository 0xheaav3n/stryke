/** Message clair pour une erreur réseau : parcourt toute la chaîne des causes (fetch → undici → système). */
export function describeNetworkError(e: unknown): string {
  const parts: string[] = [];
  let c: unknown = e;
  for (let i = 0; c && i < 6; i++) {
    if (c instanceof Error) {
      const code = (c as { code?: string }).code;
      parts.push(`${c.name} ${code ?? ""} ${c.message}`);
      c = c.cause;
    } else {
      parts.push(String(c));
      break;
    }
  }
  const all = parts.join(" | ");
  if (/Proxy response \((403|407)\)|tunnel/i.test(all)) return "accès refusé par le pare-feu réseau de cet environnement (domaine non autorisé)";
  if (/ENOTFOUND|EAI_AGAIN/.test(all)) return "adresse introuvable (DNS)";
  if (/ECONNREFUSED/.test(all)) return "connexion refusée par le serveur";
  if (/ECONNRESET|UND_ERR_SOCKET/.test(all)) return "connexion interrompue par le serveur";
  if (/TimeoutError|timed out|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT/i.test(all)) return "délai de réponse dépassé";
  if (/CERT|certificate|SSL|TLS/i.test(all)) return "certificat de sécurité invalide";
  const first = e instanceof Error ? e.message : String(e);
  return first.slice(0, 160);
}
