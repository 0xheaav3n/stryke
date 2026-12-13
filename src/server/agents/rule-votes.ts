import type { Candidate, CastVote } from "./quant-engine";

/**
 * Votes par règles explicites de l'application, utilisés quand l'IA n'est pas disponible (quota du jour épuisé
 * sur tous les modèles, ou réponse inexploitable). Ce n'est pas de l'IA : chaque vote applique une règle
 * affichée telle quelle à l'utilisateur, sur les chiffres de la table des candidats.
 */

export interface RuleTurn {
  headline: string;
  points: string[];
  votes: { candidate: string; vote: "POUR" | "CONTRE"; reason: string }[];
}

const pct = (p: number) => `${Math.round(p * 100)} %`;
const pts = (x: number) => `${Math.round(Math.abs(x) * 100)} pts`;
const ev = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1).replace(".", ",")} %`;
const odds = (x: number) => x.toFixed(2).replace(".", ",");
const gap = (c: Candidate) => (c.pModel === null ? null : c.pModel - c.pMarket);

export function ruleTurn(agentId: string, cands: Candidate[], prior: CastVote[], newsCount: number): RuleTurn {
  if (agentId === "DATA_SCIENTIST") {
    const withModel = cands.filter((c) => c.pModel !== null && c.pFinal >= 0.25);
    const agree = withModel.filter((c) => Math.abs(gap(c)!) <= 0.05).sort((a, b) => Math.abs(gap(a)!) - Math.abs(gap(b)!)).slice(0, 4);
    const diverge = withModel.filter((c) => Math.abs(gap(c)!) > 0.08).sort((a, b) => Math.abs(gap(b)!) - Math.abs(gap(a)!)).slice(0, 4);
    return {
      headline: `${agree.length} sélections où modèle et marché concordent, ${diverge.length} où ils divergent`,
      points: ["Règle : écart modèle-marché ≤ 5 pts = chiffres solides ; > 8 pts = chiffre douteux."],
      votes: [
        ...agree.map((c) => ({ candidate: c.ref, vote: "POUR" as const, reason: `modèle ${pct(c.pModel!)} et marché ${pct(c.pMarket)} concordent (écart ${pts(gap(c)!)})` })),
        ...diverge.map((c) => ({ candidate: c.ref, vote: "CONTRE" as const, reason: `le modèle s'écarte de ${pts(gap(c)!)} du marché : chiffre peu sûr` })),
      ],
    };
  }
  if (agentId === "SCOUT") {
    return {
      headline: "Lecture des actualités impossible sans l'IA : aucun vote",
      points: [newsCount ? `${newsCount} article(s) rattaché(s) aux matchs, à lire dans « Articles lus par les agents ».` : "Aucune actualité rattachée à ces matchs."],
      votes: [],
    };
  }
  if (agentId === "QUANT") {
    const byEv = [...cands].sort((a, b) => b.ev - a.ev);
    const pour = byEv.filter((c) => c.ev > -0.04).slice(0, 4);
    const contre = byEv.filter((c) => c.ev < -0.06).slice(-2);
    return {
      headline: pour.length ? `Les ${pour.length} meilleures espérances de la table` : "Aucune sélection à espérance correcte",
      points: ["Règle : POUR les 4 meilleures EV (au-dessus de −4 %), CONTRE les EV sous −6 %."],
      votes: [
        ...pour.map((c) => ({ candidate: c.ref, vote: "POUR" as const, reason: `cote ${odds(c.odds)}, EV ${ev(c.ev)}` })),
        ...contre.map((c) => ({ candidate: c.ref, vote: "CONTRE" as const, reason: `EV ${ev(c.ev)} : marge trop lourde` })),
      ],
    };
  }
  if (agentId === "CONTRARIAN") {
    const backed = [...new Set(prior.filter((v) => v.agentId === "QUANT" && v.vote === "POUR").map((v) => v.candidate))];
    const votes = backed.flatMap((ref): RuleTurn["votes"] => {
      const c = cands.find((x) => x.ref === ref);
      if (!c) return [];
      const g = gap(c);
      const risks = [
        g !== null && Math.abs(g) > 0.08 ? `le modèle s'écarte de ${pts(g)} du marché` : null,
        c.margin > 0.07 ? `marge du marché ${pct(c.margin)}` : null,
        !c.fresh ? "cote ancienne" : null,
      ].filter(Boolean);
      return risks.length
        ? [{ candidate: ref, vote: "CONTRE" as const, reason: risks.join(", ") }]
        : [{ candidate: ref, vote: "POUR" as const, reason: `résiste : ${g === null ? "pas de modèle" : `écart ${pts(g)}`}, marge ${pct(c.margin)}, cote récente` }];
    });
    return {
      headline: `${votes.filter((v) => v.vote === "CONTRE").length} risque(s) relevé(s) sur les choix du Quant`,
      points: ["Règle : CONTRE si écart modèle-marché > 8 pts, marge > 7 % ou cote ancienne."],
      votes,
    };
  }
  return { headline: "Aucun vote", points: [], votes: [] };
}
