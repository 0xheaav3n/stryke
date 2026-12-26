import type { TableMatch } from "@/server/agents/analyst-report";

/**
 * Combinés du jour (partie pure, testée) : à partir des pronostics du billet (matchs différents, donc chances
 * multipliées), un combiné prudent (2 sélections, cote autour de 2) et un audacieux (3 ou 4 sélections, cote autour
 * de 5), en gardant celui qui paie le plus par rapport à sa chance. Seulement des cotes relevées.
 */
export interface ComboLeg {
  matchId: string;
  matchLabel: string;
  competition: string;
  market: string;
  selection: string;
  label: string;
  odds: number;
  p: number;
}
export interface Combo {
  kind: "prudent" | "audacieux";
  legs: ComboLeg[];
  odds: number;
  p: number;
  value: number;
}

const RULES = {
  prudent: { sizes: [2], min: 1.7, max: 2.8, minP: 0.4 },
  audacieux: { sizes: [3, 4], min: 3.5, max: 8, minP: 0.15 },
} as const;

function subsets<T>(list: T[], k: number): T[][] {
  if (k === 0) return [[]];
  const out: T[][] = [];
  list.forEach((x, i) => {
    for (const rest of subsets(list.slice(i + 1), k - 1)) out.push([x, ...rest]);
  });
  return out;
}

export function dailyCombos(matches: TableMatch[], now: Date): Combo[] {
  const legs: ComboLeg[] = matches
    .filter((m) => m.pick && !m.pick.unpriced && m.pick.odds >= 1.2 && m.pick.ev > -0.03 && new Date(m.kickoff).getTime() > now.getTime() && m.confiance !== "faible")
    .sort((a, b) => b.pick!.p - a.pick!.p)
    .slice(0, 10)
    .map((m) => ({ matchId: m.matchId, matchLabel: m.label, competition: m.competition, market: m.pick!.market, selection: m.pick!.selection, label: m.pick!.label, odds: m.pick!.odds, p: m.pick!.p }));
  const out: Combo[] = [];
  const used = new Set<string>();
  for (const kind of ["prudent", "audacieux"] as const) {
    const r = RULES[kind];
    let best: Combo | null = null;
    for (const k of r.sizes)
      for (const set of subsets(legs, k)) {
        const odds = set.reduce((a, l) => a * l.odds, 1);
        const p = set.reduce((a, l) => a * l.p, 1);
        if (odds < r.min || odds > r.max || p < r.minP) continue;
        // le combiné audacieux ne doit pas être le prudent avec une sélection en plus
        if (kind === "audacieux" && used.size && [...used].every((id) => set.some((l) => l.matchId === id)) && set.length === used.size + 1) continue;
        const value = p * odds - 1;
        if (!best || value > best.value || (value === best.value && p > best.p)) best = { kind, legs: set, odds, p, value };
      }
    if (best) {
      out.push(best);
      if (kind === "prudent") best.legs.forEach((l) => used.add(l.matchId));
    }
  }
  return out;
}
