import type { TableMatch } from "@/server/agents/analyst-report";

/** Nombre de pronostics mis en avant sur le billet : au plus 5, au moins 3 quand la confiance le permet. */
export const BEST_MAX = 5;
export const BEST_MIN = 3;

const CONF = { forte: 0, moyenne: 1, faible: 2 } as const;
const PRICE = { bonne: 0, juste: 1, basse: 2 } as const;

/** Ordre du billet : confiance, puis prix, puis chance du pronostic, puis heure ; les matchs sans pronostic à la fin. */
export function billetOrder(a: TableMatch, b: TableMatch) {
  return (
    Number(!a.pick) - Number(!b.pick) ||
    CONF[a.confiance] - CONF[b.confiance] ||
    (a.price ? PRICE[a.price] : 3) - (b.price ? PRICE[b.price] : 3) ||
    (b.pick?.p ?? 0) - (a.pick?.p ?? 0) ||
    a.kickoff.localeCompare(b.kickoff)
  );
}

/**
 * Les meilleurs pronostics du jour : ceux en confiance forte (5 au plus), complétés par la confiance moyenne
 * jusqu'à 3. Jamais un pronostic en confiance faible ni un pronostic choisi par l'application faute de réponse.
 * Les autres matchs restent disponibles, repliés.
 */
export function splitBillet(matches: TableMatch[]): { best: TableMatch[]; rest: TableMatch[] } {
  const sorted = matches.slice().sort(billetOrder);
  const eligible = sorted.filter((m) => m.pick && !m.fallback);
  const best = eligible.filter((m) => m.confiance === "forte").slice(0, BEST_MAX);
  for (const m of eligible) {
    if (best.length >= BEST_MIN) break;
    if (m.confiance === "moyenne" && !best.includes(m)) best.push(m);
  }
  best.sort(billetOrder);
  return { best, rest: sorted.filter((m) => !best.includes(m)) };
}
