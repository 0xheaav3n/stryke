/**
 * Bilan « papier » des options du Lab (aucune mise réelle) : pour chaque niveau de risque,
 * taux de réussite, ROI à mise fixe (1 unité par option) et CLV moyenne (cote prise / cote de clôture − 1).
 * Et, pour chaque spécialiste, la part de ses votes POUR qui se sont révélés gagnants.
 */

export interface RecordLeg {
  odds: number;
  closingOdds: number | null;
  result: string | null;
}

export interface RecordOption {
  risk: string | null;
  odds: number;
  result: string | null;
  createdAt: Date;
  support: string | null;
  legs: RecordLeg[];
}

export interface TierRecord {
  tier: string;
  settled: number;
  won: number;
  pending: number;
  hitRate: number | null;
  roi: number | null;
  clv: number | null;
}

export interface AgentRecord {
  agentId: string;
  pour: number;
  won: number;
}

/** CARTE : paris de valeur de l'analyste ; PRONO : pronos des matchs sans valeur ; les trois autres : options de l'ancien mode débat. */
export const TIERS = ["CARTE", "PRONO", "PRUDENT", "EQUILIBRE", "AUDACIEUX"] as const;

export function tierRecord(options: RecordOption[], now: Date, days: number): TierRecord[] {
  const since = now.getTime() - days * 86400_000;
  const recent = options.filter((o) => o.risk && o.createdAt.getTime() >= since);
  return TIERS.map((tier) => {
    const mine = recent.filter((o) => o.risk === tier);
    const settled = mine.filter((o) => o.result === "WON" || o.result === "LOST");
    const won = settled.filter((o) => o.result === "WON");
    const profit = settled.reduce((a, o) => a + (o.result === "WON" ? o.odds - 1 : -1), 0);
    const clvs = mine.flatMap((o) => o.legs.filter((l) => l.closingOdds && l.closingOdds > 1).map((l) => l.odds / l.closingOdds! - 1));
    return {
      tier,
      settled: settled.length,
      won: won.length,
      pending: mine.length - settled.length,
      hitRate: settled.length ? won.length / settled.length : null,
      roi: settled.length ? profit / settled.length : null,
      clv: clvs.length ? clvs.reduce((a, x) => a + x, 0) / clvs.length : null,
    };
  });
}

/** Votes POUR des spécialistes sur les sélections retenues et réglées (une sélection comptée une fois par option). */
export function agentRecord(options: RecordOption[], now: Date, days: number): AgentRecord[] {
  const since = now.getTime() - days * 86400_000;
  const acc = new Map<string, AgentRecord>();
  for (const o of options) {
    if (!o.support || o.createdAt.getTime() < since) continue;
    let parsed: { legs?: { pour?: string[] }[] };
    try {
      parsed = JSON.parse(o.support);
    } catch {
      continue;
    }
    (parsed.legs ?? []).forEach((s, i) => {
      const leg = o.legs[i];
      if (!leg || (leg.result !== "WON" && leg.result !== "LOST")) return;
      for (const a of s.pour ?? []) {
        const r = acc.get(a) ?? { agentId: a, pour: 0, won: 0 };
        r.pour++;
        if (leg.result === "WON") r.won++;
        acc.set(a, r);
      }
    });
  }
  return [...acc.values()];
}
