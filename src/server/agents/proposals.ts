import { MAX_LEGS, totalOdds } from "@/features/bankroll/combo";

/**
 * Contrôle des propositions des agents : une proposition n'est retenue que si chaque sélection
 * correspond à une cote réellement stockée en base. La cote utilisée est TOUJOURS celle de la base,
 * jamais celle écrite par le modèle.
 */

export interface TableMatch {
  ref: string;
  id: string;
  label: string; // "Arsenal – Chelsea"
  home: string;
  away: string;
  competition: string;
  status: string;
  kickoff: Date;
  odds: { market: string; selection: string; price: number; bookmaker: string }[];
}

export interface RawLeg {
  match: string;
  market: string;
  selection: string;
  estimatedProbability?: number | null;
}

export interface CheckedLeg {
  matchId: string;
  ref: string;
  matchLabel: string;
  competition: string;
  market: string;
  selection: string;
  odds: number;
  bookmaker: string;
  estimatedProbability: number | null;
}

export const MAX_PROPOSAL_LEGS = Math.min(6, MAX_LEGS);

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/(\d)\.(\d)/g, "$1,$2")
    .replace(/[«»"']/g, "")
    .replace(/\s+/g, " ")
    .trim();

function findQuote(m: TableMatch, market: string, selection: string) {
  const nm = norm(market);
  let ns = norm(selection);
  // tolérances de formulation, uniquement vers une sélection qui existe en base
  if (nm === "1x2") {
    if (ns === norm(m.home) || ns === "domicile" || ns === "victoire domicile") ns = "1";
    else if (ns === norm(m.away) || ns === "exterieur" || ns === "victoire exterieur") ns = "2";
    else if (ns === "nul" || ns === "match nul" || ns === "draw") ns = "x";
  }
  ns = ns.replace(/^over /, "plus de ").replace(/^under /, "moins de ");
  return m.odds.find((o) => norm(o.market) === nm && norm(o.selection) === ns) ?? null;
}

export function checkProposal(legs: RawLeg[], table: TableMatch[], now: Date): { ok: true; legs: CheckedLeg[]; totalOdds: number } | { ok: false; reason: string } {
  if (!legs.length) return { ok: false, reason: "aucune sélection" };
  if (legs.length > MAX_PROPOSAL_LEGS) return { ok: false, reason: `plus de ${MAX_PROPOSAL_LEGS} sélections` };
  const seen = new Set<string>();
  const out: CheckedLeg[] = [];
  for (const l of legs) {
    // le modèle écrit parfois « M1 Napoli – Milan » : seule la référence M# compte
    const ref = /\bM\d+\b/i.exec(l.match)?.[0] ?? l.match.trim();
    const m = table.find((t) => t.ref.toLowerCase() === ref.toLowerCase());
    if (!m) return { ok: false, reason: `match « ${l.match} » absent de la table` };
    if (seen.has(m.id)) return { ok: false, reason: `deux sélections sur ${m.ref} (combiné corrélé refusé)` };
    seen.add(m.id);
    if (m.status !== "SCHEDULED" || m.kickoff.getTime() <= now.getTime() + 5 * 60_000) return { ok: false, reason: `${m.ref} a déjà commencé ou n'est plus à venir` };
    const q = findQuote(m, l.market, l.selection);
    if (!q) return { ok: false, reason: `aucune cote réelle pour ${m.ref} « ${l.market} / ${l.selection} »` };
    // une probabilité donnée en pourcentage (ex. 75,4) est ramenée à 0,754
    const raw = typeof l.estimatedProbability === "number" && l.estimatedProbability > 1 && l.estimatedProbability < 100 ? l.estimatedProbability / 100 : l.estimatedProbability;
    const p = typeof raw === "number" && raw > 0 && raw < 1 ? raw : null;
    out.push({ matchId: m.id, ref: m.ref, matchLabel: m.label, competition: m.competition, market: q.market, selection: q.selection, odds: q.price, bookmaker: q.bookmaker, estimatedProbability: p });
  }
  return { ok: true, legs: out, totalOdds: totalOdds(out) };
}

/** Probabilité estimée d'un combiné (indépendance supposée) et espérance par euro misé. */
export function proposalEdge(legs: CheckedLeg[]) {
  if (legs.some((l) => l.estimatedProbability === null)) return null;
  const p = legs.reduce((a, l) => a * l.estimatedProbability!, 1);
  return { probability: p, expectedValue: p * totalOdds(legs) - 1 };
}

/** Fourchettes de cote totale de chaque niveau de risque du ticket. */
export const RISK_RANGES = {
  PRUDENT: [1.3, 1.95],
  EQUILIBRE: [1.95, 3.6],
  AUDACIEUX: [3.6, 15],
} as const;
export type RiskTier = keyof typeof RISK_RANGES;

export const riskOf = (odds: number): RiskTier | null =>
  (Object.keys(RISK_RANGES) as RiskTier[]).find((r) => odds >= RISK_RANGES[r][0] && odds < RISK_RANGES[r][1]) ?? null;

const legKey = (l: CheckedLeg) => `${l.matchId}|${l.market}|${l.selection}`;
export const comboKey = (legs: CheckedLeg[]) => legs.map(legKey).sort().join("+");

/**
 * Compose, à partir de sélections déjà contrôlées (cotes réelles), le combiné le plus probable dont la cote
 * totale tombe dans la fourchette du niveau demandé : au plus une sélection par match, 1 à 4 sélections.
 * Probabilité d'une sélection : celle estimée par l'agent, sinon la probabilité implicite de la cote.
 */
export function composeForTier(pool: CheckedLeg[], tier: RiskTier, exclude: Set<string>): CheckedLeg[] | null {
  const [lo, hi] = RISK_RANGES[tier];
  const legs = [...new Map(pool.map((l) => [legKey(l), l])).values()].slice(0, 20);
  const prob = (l: CheckedLeg) => l.estimatedProbability ?? 1 / l.odds;
  let best: { legs: CheckedLeg[]; p: number } | null = null;
  const walk = (start: number, cur: CheckedLeg[], odds: number, p: number) => {
    if (cur.length && odds >= lo && odds < hi && !exclude.has(comboKey(cur)) && (!best || p > best.p)) best = { legs: [...cur], p };
    if (cur.length >= 4 || odds >= hi) return;
    for (let i = start; i < legs.length; i++) {
      const l = legs[i]!;
      if (cur.some((c) => c.matchId === l.matchId)) continue;
      cur.push(l);
      walk(i + 1, cur, odds * l.odds, p * prob(l));
      cur.pop();
    }
  };
  walk(0, [], 1, 1);
  return (best as { legs: CheckedLeg[] } | null)?.legs ?? null;
}
