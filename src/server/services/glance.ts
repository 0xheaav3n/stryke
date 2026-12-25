import "server-only";
import { db } from "@/server/db";
import { devig } from "@/server/agents/quant-engine";
import { legPick } from "@/features/bankroll/combo";

export interface Glance {
  /** Chances 1 / N / 2 lues dans les cotes moyennes (marge retirée), si le match est coté */
  probs: [number, number, number] | null;
  /** Dernier prono du Lab sur ce match */
  pick: { label: string; probability: number | null; odds: number; why: string | null } | null;
}

/** Aperçu d'un coup d'œil pour une liste de matchs : favori et prono du Lab, en deux lectures groupées. */
export async function matchGlance(matches: { id: string; homeTeam: { name: string }; awayTeam: { name: string } }[]): Promise<Record<string, Glance>> {
  if (!matches.length) return {};
  const ids = matches.map((m) => m.id);
  const [quotes, legs] = await Promise.all([
    db.oddsQuote.findMany({ where: { matchId: { in: ids }, market: "1X2" }, select: { matchId: true, selection: true, price: true, avgPrice: true } }),
    db.suggestionLeg.findMany({
      where: { matchId: { in: ids }, suggestion: { risk: { not: null }, kind: "SINGLE" } },
      orderBy: { suggestion: { createdAt: "desc" } },
      select: { matchId: true, market: true, selection: true, odds: true, estimatedProbability: true, suggestion: { select: { rationale: true } } },
    }),
  ]);
  const out: Record<string, Glance> = {};
  for (const m of matches) {
    const q = (s: string) => quotes.find((o) => o.matchId === m.id && o.selection === s);
    const q1 = q("1"), qx = q("X"), q2 = q("2");
    const probs = q1 && qx && q2 ? (devig([q1.avgPrice ?? q1.price, qx.avgPrice ?? qx.price, q2.avgPrice ?? q2.price]).probs as [number, number, number]) : null;
    const leg = legs.find((l) => l.matchId === m.id);
    out[m.id] = {
      probs,
      pick: leg ? { label: legPick(`${m.homeTeam.name} – ${m.awayTeam.name}`, leg.market, leg.selection), probability: leg.estimatedProbability, odds: leg.odds, why: leg.suggestion.rationale || null } : null,
    };
  }
  return out;
}
