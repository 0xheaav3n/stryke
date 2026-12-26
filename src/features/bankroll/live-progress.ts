import { settleByScore } from "./combo";

/**
 * Pari en cours pendant un match (partie pure, testée) : à partir du score actuel, la sélection est-elle déjà
 * acquise, perdue, en bonne voie ou à suivre ? On regarde le résultat avec le score actuel et avec les buts qui
 * peuvent encore arriver (jusqu'à 4 de chaque côté, les moins nombreux étant les plus probables).
 */
export type LiveState = "won" | "lost" | "winning" | "losing" | "unknown";

export interface LiveProgress {
  state: LiveState;
  /** part pondérée des suites de match qui font gagner la sélection (0 à 1), null si inconnue */
  chance: number | null;
}

const MAX_EXTRA = 4;

export function liveProgress(market: string, selection: string, home: number, away: number): LiveProgress {
  const now = settleByScore(market, selection, home, away);
  if (!now) return { state: "unknown", chance: null };
  let won = 0, total = 0, allWon = true, allLost = true;
  for (let dh = 0; dh <= MAX_EXTRA; dh++)
    for (let da = 0; da <= MAX_EXTRA; da++) {
      const r = settleByScore(market, selection, home + dh, away + da);
      const w = 0.45 ** (dh + da);
      total += w;
      if (r === "WON") {
        won += w;
        allLost = false;
      } else allWon = false;
    }
  if (allWon) return { state: "won", chance: 1 };
  if (allLost) return { state: "lost", chance: 0 };
  return { state: now === "WON" ? "winning" : "losing", chance: won / total };
}

/** État d'un pari (simple ou combiné) à partir de ses sélections en cours ou déjà réglées. */
export function betLiveState(legs: { status: string; live: LiveProgress | null }[]): LiveState {
  const states = legs.map((l) => (l.status === "WON" ? "won" : l.status === "LOST" ? "lost" : l.status === "VOID" ? "won" : (l.live?.state ?? "unknown")));
  if (states.includes("lost")) return "lost";
  if (states.every((s) => s === "won")) return "won";
  if (states.includes("losing")) return "losing";
  if (states.includes("unknown")) return "unknown";
  return "winning";
}

export const LIVE_LABEL: Record<LiveState, string> = { won: "gagné", lost: "perdu", winning: "en bonne voie", losing: "à suivre", unknown: "en cours" };

/** Buts qu'il manque pour qu'une sélection « buts » passe (« Plus de 2,5 », « les deux marquent : oui »), sinon null. */
export function goalsNeeded(market: string, selection: string, home: number, away: number): number | null {
  const over = /^Plus de (\d+)[.,]5$/.exec(selection);
  if (over && market.startsWith("Plus/Moins")) return Math.max(0, Number(over[1]) + 1 - home - away);
  if (market === "Les deux équipes marquent" && selection === "Oui") return Number(home === 0) + Number(away === 0);
  return null;
}
