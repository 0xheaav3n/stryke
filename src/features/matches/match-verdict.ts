import type { WhyPoint } from "@/features/ai-room/why-points";

/**
 * Avis du Lab sur un match (partie pure, testée) : une phrase de verdict, jusqu'à 3 paris rangés du plus sûr au plus
 * risqué, « pas de pari » quand aucune cote ne paie le risque, et l'écart avec les bookmakers quand il est net.
 */
export interface VerdictBet {
  label: string;
  market: string;
  selection: string;
  p: number;
  odds: number;
  /** gain espéré par euro misé */
  ev: number;
  /** cote non relevée : `odds` est la cote minimale à obtenir */
  unpriced?: boolean;
}
export interface Outcome {
  home: number;
  draw: number;
  away: number;
}
export interface Gap {
  team: string;
  lab: number;
  market: number;
}

const pc = (p: number) => `${Math.round(p * 100)}\u00a0%`;
const n2 = (x: number) => x.toFixed(2).replace(".", ",");

/** Les 3 paris retenus, du plus probable au moins probable. */
export const rankBets = (bets: VerdictBet[], limit = 3) =>
  bets
    .filter((b, i, all) => all.findIndex((x) => x.market === b.market && x.selection === b.selection) === i)
    .slice(0, limit)
    .sort((a, b) => b.p - a.p);

export const confidenceOf = (b: VerdictBet) => (b.p >= 0.6 ? "forte" : b.p >= 0.45 ? "moyenne" : "faible");

/** Écart Lab / bookmakers sur le 1N2 : le plus grand, s'il dépasse `min` (8 points). */
export function marketGap(lab: Outcome | null, market: Outcome | null, names: { home: string; away: string }, min = 0.08): Gap | null {
  if (!lab || !market) return null;
  const sides = [
    { team: names.home, lab: lab.home, market: market.home },
    { team: "le nul", lab: lab.draw, market: market.draw },
    { team: names.away, lab: lab.away, market: market.away },
  ];
  const g = sides.sort((a, b) => Math.abs(b.lab - b.market) - Math.abs(a.lab - a.market))[0]!;
  return Math.abs(g.lab - g.market) >= min - 1e-9 ? g : null;
}

export const gapText = (g: Gap) =>
  `${g.lab > g.market ? "Plus confiant" : "Moins confiant"} que les bookmakers sur ${g.team} : ${pc(g.lab)} contre ${pc(g.market)}. Le Lab lit la forme et les buts ; les cotes intègrent aussi blessures et compositions.`;

/** Phrase de verdict. */
export function verdictText(o: Outcome, names: { home: string; away: string }, bets: VerdictBet[], winOdds: { home: number | null; away: number | null }): string {
  const favHome = o.home >= o.away;
  const fav = favHome ? names.home : names.away;
  const pFav = favHome ? o.home : o.away;
  const top = bets[0];
  if (!top) return pFav < 0.5 ? "Match serré, pas de pari conseillé." : `${fav} favori, mais aucune cote ne paie assez le risque : pas de pari.`;
  const favWin = top.market === "1X2" && top.selection === (favHome ? "1" : "2");
  if (favWin) return `${fav} devrait gagner, et la cote le paie bien.`;
  const price = favHome ? winOdds.home : winOdds.away;
  if (pFav >= 0.58) return `${fav} doit gagner${price ? `, mais sa cote (${n2(price)}) est trop basse` : ""}. Mieux vaut jouer « ${top.label} ».`;
  if (pFav < 0.45) return `Match ouvert : le Lab préfère « ${top.label} ».`;
  return `${fav} part favori ; le Lab joue « ${top.label} ».`;
}

/** Pourquoi, sans dossier de la table : forme sur 5 matchs, buts attendus, prix du pari principal. */
export function provisionalWhy(
  names: { home: string; away: string },
  form: { home: ("V" | "N" | "D")[]; away: ("V" | "N" | "D")[] },
  xg: { home: number; away: number } | null,
  top: VerdictBet | null,
): WhyPoint[] {
  const out: WhyPoint[] = [];
  const rec = (f: ("V" | "N" | "D")[]) => `${f.filter((x) => x === "V").length}V ${f.filter((x) => x === "N").length}N ${f.filter((x) => x === "D").length}D`;
  if (form.home.length >= 3 && form.away.length >= 3) out.push({ icon: "forme", label: "Forme", text: `${names.home} ${rec(form.home)} · ${names.away} ${rec(form.away)} (5 derniers)` });
  if (xg) out.push({ icon: "enjeu", label: "Buts attendus", text: `${names.home} ${xg.home.toFixed(1).replace(".", ",")} · ${names.away} ${xg.away.toFixed(1).replace(".", ",")}` });
  if (top) out.push({ icon: "prix", label: "Prix", text: top.unpriced ? `« ${top.label} » : Lab ${pc(top.p)}, à jouer à ${n2(top.odds)} ou plus.` : `« ${top.label} » : Lab ${pc(top.p)}, la cote ${n2(top.odds)} paie ${top.ev >= 0 ? "+" : ""}${Math.round(top.ev * 100)}\u00a0%.` });
  return out;
}
