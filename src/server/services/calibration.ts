import "server-only";
import { db } from "@/server/db";
import { addPairs, emptyBins, fitCurve, mergeBins, type Bins, type CalPoint } from "@/server/agents/calibration";
import { HISTORY_MARKET, HISTORY_MATCHES, HISTORY_MODEL } from "@/server/agents/calibration-history";
import { mondayOf } from "@/features/bankroll/week-report";

/**
 * Calibrage du Lab : historique (16 000 matchs passés) + pronostics réels du Lab réglés depuis, recalculé chaque lundi
 * et gardé en base. Deux courbes : probabilités tirées des cotes (« marché ») et du modèle de buts seul (« modèle »).
 */
export interface Calibration {
  week: string;
  market: CalPoint[];
  model: CalPoint[];
  /** pronostics réels du Lab pris en compte (et leurs comptes par tranche) */
  live: { n: number; market: Bins; model: Bins };
  /** contre le marché : pronos où le Lab s'écartait de plus de 8 points des bookmakers */
  disagree: { n: number; won: number; staked: number; profit: number };
  historyMatches: number;
}

const KEY = "lab-calibration";
/** un prono réel du Lab compte pour deux matchs d'historique : c'est exactement ce qu'il annonce aujourd'hui */
const LIVE_WEIGHT = 2;
export const DISAGREE_GAP = 0.08;

async function compute(week: string): Promise<Calibration> {
  const rows = await db.suggestionLeg.findMany({
    where: { result: { in: ["WON", "LOST"] }, suggestion: { risk: { not: null }, NOT: { risk: { startsWith: "LAB_" } } } },
    select: { odds: true, result: true, estimatedProbability: true, marketProb: true, modelProb: true, suggestion: { select: { support: true } } },
  });
  const mk: { p: number; hit: boolean }[] = [], md: { p: number; hit: boolean }[] = [];
  const disagree = { n: 0, won: 0, staked: 0, profit: 0 };
  for (const r of rows) {
    const hit = r.result === "WON";
    const unpriced = /"unpriced":true/.test(r.suggestion.support ?? "");
    const p = r.estimatedProbability ?? (unpriced ? r.modelProb : r.marketProb);
    if (p != null) (unpriced ? md : mk).push({ p, hit });
    if (!unpriced && r.modelProb != null && r.marketProb != null && Math.abs(r.modelProb - r.marketProb) >= DISAGREE_GAP) {
      disagree.n++;
      disagree.won += Number(hit);
      disagree.staked += 1;
      disagree.profit += hit ? r.odds - 1 : -1;
    }
  }
  const live = { n: mk.length + md.length, market: addPairs(emptyBins(), mk), model: addPairs(emptyBins(), md) };
  return {
    week,
    market: fitCurve(mergeBins(HISTORY_MARKET, addPairs(emptyBins(), mk, LIVE_WEIGHT))),
    model: fitCurve(mergeBins(HISTORY_MODEL, addPairs(emptyBins(), md, LIVE_WEIGHT))),
    live,
    disagree,
    historyMatches: HISTORY_MATCHES,
  };
}

/** Calibrage de la semaine (recalculé le lundi, à la première demande). En cas d'erreur : l'historique seul. */
export async function getCalibration(now = new Date()): Promise<Calibration> {
  const week = mondayOf(now);
  try {
    const row = await db.appState.findUnique({ where: { key: KEY } });
    if (row) {
      const c = JSON.parse(row.value) as Calibration;
      if (c.week === week && c.historyMatches === HISTORY_MATCHES) return c;
    }
    const c = await compute(week);
    const v = JSON.stringify(c);
    await db.appState.upsert({ where: { key: KEY }, create: { key: KEY, value: v }, update: { value: v } });
    return c;
  } catch {
    return { week, market: fitCurve(HISTORY_MARKET), model: fitCurve(HISTORY_MODEL), live: { n: 0, market: emptyBins(), model: emptyBins() }, disagree: { n: 0, won: 0, staked: 0, profit: 0 }, historyMatches: HISTORY_MATCHES };
  }
}
