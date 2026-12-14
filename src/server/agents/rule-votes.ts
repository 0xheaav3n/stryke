import type { Candidate, CastVote } from "./quant-engine";

/**
 * Votes par règles explicites de l'application, utilisés quand l'IA n'est pas disponible (quota du jour épuisé
 * sur tous les modèles, ou réponse inexploitable). Ce n'est pas de l'IA : chaque vote applique une règle
 * affichée telle quelle à l'utilisateur, sur les chiffres de la table des candidats.
 */

export interface RuleTurn {
  headline: string;
  points: string[];
  votes: { candidate: string; vote: "POUR" | "CONTRE" | "REEVALUER"; reason: string; evidence?: string; alternative?: string }[];
}

const pct = (p: number) => `${Math.round(p * 100)} %`;
const pts = (x: number) => `${Math.round(Math.abs(x) * 100)} pts`;
const odds = (x: number) => x.toFixed(2).replace(".", ",");
const gap = (c: Candidate) => (c.pModel === null ? null : c.pModel - c.pMarket);

export function ruleTurn(agentId: string, cands: Candidate[], prior: CastVote[], newsCount: number): RuleTurn {
  if (agentId === "DATA_SCIENTIST") {
    const withModel = cands.filter((c) => c.pModel !== null && c.pFinal >= 0.25);
    const agree = withModel.filter((c) => Math.abs(gap(c)!) <= 0.05).sort((a, b) => Math.abs(gap(a)!) - Math.abs(gap(b)!)).slice(0, 4);
    const diverge = withModel.filter((c) => Math.abs(gap(c)!) > 0.08).sort((a, b) => Math.abs(gap(b)!) - Math.abs(gap(a)!)).slice(0, 4);
    return {
      headline: agree.length ? "Je garde les paris où notre calcul et les bookmakers sont d'accord" : "Notre calcul et les bookmakers ne s'accordent sur rien de net",
      points: ["Règle : d'accord à 5 points près = solide ; plus de 8 points d'écart = douteux."],
      votes: [
        ...agree.map((c) => ({ candidate: c.ref, vote: "POUR" as const, reason: `notre calcul et les bookmakers sont d'accord (${pct(c.pMarket)})` })),
        ...diverge.map((c) => ({ candidate: c.ref, vote: "CONTRE" as const, reason: `notre calcul s'écarte de ${pts(gap(c)!)} des bookmakers : douteux` })),
      ],
    };
  }
  if (agentId === "SCOUT") {
    return {
      headline: "Sans l'IA, je ne peux pas lire les actus : je passe mon tour",
      points: [newsCount ? `${newsCount} article(s) rattaché(s) aux matchs, à lire dans « Articles lus par les agents ».` : "Aucune actualité rattachée à ces matchs."],
      votes: [],
    };
  }
  if (agentId === "QUANT") {
    const byEv = [...cands].sort((a, b) => b.ev - a.ev);
    const pour = byEv.filter((c) => c.ev > -0.04).slice(0, 4);
    const contre = byEv.filter((c) => c.ev < -0.06).slice(-2);
    return {
      headline: pour.length ? "Je garde les cotes les plus justes au vu des chances" : "Aucune cote ne paie assez le risque",
      points: ["Règle : je soutiens les 4 cotes les plus justes, je refuse les plus mal payées."],
      votes: [
        ...pour.map((c) => ({ candidate: c.ref, vote: "POUR" as const, reason: c.ev > 0.03 ? `cote ${odds(c.odds)} : paie plus que le risque` : `cote ${odds(c.odds)} correcte au vu des chances` })),
        ...contre.map((c) => ({ candidate: c.ref, vote: "CONTRE" as const, reason: `cote ${odds(c.odds)} trop basse pour le risque` })),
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
        g !== null && Math.abs(g) > 0.08 ? `notre calcul s'écarte trop des bookmakers` : null,
        c.margin > 0.07 ? "les bookmakers se gardent une grosse marge" : null,
        !c.fresh ? "cote pas mise à jour récemment" : null,
      ].filter(Boolean);
      // victoire contestée : la double chance du même match couvre le nul
      const cover = c.market === "1X2" && c.selection !== "X" ? cands.find((x) => x.matchId === c.matchId && x.market === "Double chance" && x.selection === (c.selection === "1" ? "1X" : "X2")) : undefined;
      if (risks.length && cover)
        return [{ candidate: ref, vote: "REEVALUER" as const, reason: `${risks[0]} : mieux vaut couvrir le nul`, evidence: `cote ${odds(c.odds)}, bookmakers à ${pct(c.pMarket)}`, alternative: cover.ref }];
      return risks.length
        ? [{ candidate: ref, vote: "CONTRE" as const, reason: risks.join(", ") }]
        : [{ candidate: ref, vote: "POUR" as const, reason: "rien d'inquiétant relevé" }];
    });
    return {
      headline: votes.some((v) => v.vote === "CONTRE") ? "Attention, certains choix du Quant ont un défaut" : "Je cherche la faille, mais les choix du Quant tiennent",
      points: ["Règle : je refuse si notre calcul diverge trop, si la marge est grosse ou si la cote est ancienne."],
      votes,
    };
  }
  return { headline: "Aucun vote", points: [], votes: [] };
}
