/**
 * Garde-fou : un pourcentage cité par un spécialiste qui ne figure pas dans le dossier (à un point près)
 * est marqué « non vérifié » plutôt que présenté comme un fait.
 */
export function flagUnverified(text: string, brief: string) {
  const known = [...brief.matchAll(/([+\-−]?\d+(?:[,.]\d+)?)\s?(?:%|pts)/g)].map((m) => Math.abs(Number(m[1]!.replace("−", "-").replace(",", "."))));
  return text.replace(/(\d+(?:[,.]\d+)?)\s?%/g, (all, n: string) => {
    const v = Number(n.replace(",", "."));
    return known.some((k) => Math.abs(k - v) <= 1) ? all : `${all} (chiffre non vérifié)`;
  });
}

