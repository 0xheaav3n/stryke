/**
 * Catalogue des paris d'avant-match étudiés par le Lab (hors paris en direct) : libellé en français courant et
 * règlement à partir du score. Partagé par le serveur (probabilités, règlement) et l'interface (libellés).
 *
 * Codage : `market` est le nom du marché, `selection` un code court (« 1 », « 1/X », « 2:3+ », « 1|Plus de 2,5 »…).
 * Les noms d'équipes ne sont jamais dans le code : ils viennent du libellé du match (« Lyon – Nice »).
 */

export type Settle = "WON" | "LOST" | null;
export interface Score {
  h: number;
  a: number;
}

/** Familles du catalogue, dans l'ordre d'affichage. */
export const FAMILIES = ["Résultat", "Mi-temps", "Buts", "Buts des équipes", "Scores et écarts", "Combinés du match", "Buteurs"] as const;
export type Family = (typeof FAMILIES)[number];

/** Marché du catalogue → famille (les marchés historiques 1X2, Double chance, Plus/Moins… y figurent aussi). */
export function familyOf(market: string): Family | null {
  if (["1X2", "Double chance", "Remboursé si nul"].includes(market)) return "Résultat";
  if (["Mi-temps", "2e mi-temps", "Mi-temps/Fin", "Buts 1re mi-temps", "Buts 2e mi-temps", "Mi-temps la plus prolifique", "Score mi-temps"].includes(market)) return "Mi-temps";
  if (market.startsWith("Plus/Moins") || ["Nombre de buts", "Tranche de buts"].includes(market)) return "Buts";
  if (["Les deux équipes marquent", "Équipe marque", "Aucun but", "Sans encaisser", "Gagne sans encaisser", "Marque dans les deux mi-temps", "Buts domicile", "Buts extérieur"].includes(market)) return "Buts des équipes";
  if (["Score exact", "Écart"].includes(market)) return "Scores et écarts";
  if (["Résultat + buts", "Double chance + buts", "Résultat + les deux marquent"].includes(market)) return "Combinés du match";
  if (market === "Buteur") return "Buteurs";
  return null;
}

const OU = /^(Plus|Moins) de (\d+(?:[.,]5))$/;
const lineOf = (s: string) => Number(s.replace(",", "."));
const ouHit = (sel: string, goals: number): boolean | null => {
  const m = OU.exec(sel);
  if (!m) return null;
  return m[1] === "Plus" ? goals > lineOf(m[2]!) : goals < lineOf(m[2]!);
};
const res = (s: Score) => (s.h > s.a ? "1" : s.h < s.a ? "2" : "X");
const dcHit = (dc: string, r: string) => dc.includes(r);

/** Libellé clair d'une sélection du catalogue, ou null si le marché n'en fait pas partie. */
export function marketLabel(matchLabel: string, market: string, selection: string): string | null {
  const [home = "Domicile", away = "Extérieur"] = matchLabel.split(" – ");
  const side = (s: string) => (s === "1" ? home : s === "2" ? away : "nul");
  const ou = (s: string) => s.toLowerCase().replace(/^(\w)/, (c) => c.toUpperCase());
  switch (market) {
    case "Remboursé si nul":
      return `${side(selection)} (remboursé si nul)`;
    case "Mi-temps":
      return selection === "X" ? "Nul à la mi-temps" : `${side(selection)} mène à la mi-temps`;
    case "2e mi-temps":
      return selection === "X" ? "Nul en 2e mi-temps" : `${side(selection)} gagne la 2e mi-temps`;
    case "Mi-temps/Fin": {
      const [a, b] = selection.split("/");
      return `Mi-temps ${a === "X" ? "nul" : side(a!)} / fin ${b === "X" ? "nul" : side(b!)}`;
    }
    case "Buts 1re mi-temps":
      return `${ou(selection)} buts en 1re mi-temps`;
    case "Buts 2e mi-temps":
      return `${ou(selection)} buts en 2e mi-temps`;
    case "Buts domicile":
      return `${home} : ${selection.toLowerCase()} buts`;
    case "Buts extérieur":
      return `${away} : ${selection.toLowerCase()} buts`;
    case "Mi-temps la plus prolifique":
      return selection === "X" ? "Autant de buts dans les deux mi-temps" : selection === "1" ? "Plus de buts en 1re mi-temps" : "Plus de buts en 2e mi-temps";
    case "Nombre de buts":
      return selection === "5+" ? "5 buts ou plus dans le match" : `Exactement ${selection} but${selection === "0" || selection === "1" ? "" : "s"} dans le match`;
    case "Tranche de buts":
      return selection === "6+" ? "6 buts ou plus" : `Entre ${selection.replace("-", " et ")} buts`;
    case "Équipe marque":
      return `${side(selection)} marque`;
    case "Aucun but":
      return "Aucun but (0-0)";
    case "Sans encaisser":
      return `${side(selection)} n'encaisse pas de but`;
    case "Gagne sans encaisser":
      return `${side(selection)} gagne sans encaisser`;
    case "Marque dans les deux mi-temps":
      return `${side(selection)} marque dans les deux mi-temps`;
    case "Score exact":
      return selection === "Autre" ? "Autre score" : `Score exact ${selection}`;
    case "Score mi-temps":
      return `Score à la mi-temps ${selection}`;
    case "Écart": {
      if (selection === "X") return "Match nul (écart)";
      const [s, n] = selection.split(":");
      return n === "3+" ? `${side(s!)} gagne par 3 buts ou plus` : `${side(s!)} gagne par ${n} but${n === "1" ? "" : "s"} exactement`;
    }
    case "Résultat + buts": {
      const [r, o] = selection.split("|");
      return `${r === "X" ? "Match nul" : `${side(r!)} gagne`} et ${o!.toLowerCase()} buts`;
    }
    case "Double chance + buts": {
      const [d, o] = selection.split("|");
      const dc = d === "1X" ? `${home} ou nul` : d === "X2" ? `${away} ou nul` : "Pas de nul";
      return `${dc} et ${o!.toLowerCase()} buts`;
    }
    case "Résultat + les deux marquent": {
      const [r, b] = selection.split("|");
      return `${r === "X" ? "Match nul" : `${side(r!)} gagne`} et ${b === "Oui" ? "les deux équipes marquent" : "une équipe au moins ne marque pas"}`;
    }
    default:
      return null;
  }
}

/**
 * Règlement d'une sélection du catalogue à partir du score final et, si connu, du score à la mi-temps.
 * null : marché inconnu, mi-temps nécessaire mais absente, ou remboursement (réglage manuel).
 */
export function settleMarket(market: string, selection: string, ft: Score, ht: Score | null = null): Settle {
  const win = (b: boolean | null): Settle => (b === null ? null : b ? "WON" : "LOST");
  const total = ft.h + ft.a;
  const r = res(ft);
  const second = ht ? { h: ft.h - ht.h, a: ft.a - ht.a } : null;
  const goals = (s: "1" | "2", sc: Score) => (s === "1" ? sc.h : sc.a);
  const against = (s: "1" | "2", sc: Score) => (s === "1" ? sc.a : sc.h);
  switch (market) {
    case "Remboursé si nul":
      return r === "X" ? null : win(r === selection);
    case "Mi-temps":
      return ht ? win(res(ht) === selection) : null;
    case "2e mi-temps":
      return second ? win(res(second) === selection) : null;
    case "Mi-temps/Fin":
      return ht ? win(`${res(ht)}/${r}` === selection) : null;
    case "Buts 1re mi-temps":
      return ht ? win(ouHit(selection, ht.h + ht.a)) : null;
    case "Buts 2e mi-temps":
      return second ? win(ouHit(selection, second.h + second.a)) : null;
    case "Buts domicile":
      return win(ouHit(selection, ft.h));
    case "Buts extérieur":
      return win(ouHit(selection, ft.a));
    case "Mi-temps la plus prolifique": {
      if (!ht || !second) return null;
      const a = ht.h + ht.a, b = second.h + second.a;
      return win((a > b ? "1" : a < b ? "2" : "X") === selection);
    }
    case "Nombre de buts":
      return win(selection === "5+" ? total >= 5 : total === Number(selection));
    case "Tranche de buts": {
      if (selection === "6+") return win(total >= 6);
      const [lo, hi] = selection.split("-").map(Number);
      return win(total >= lo! && total <= hi!);
    }
    case "Équipe marque":
      return selection === "1" || selection === "2" ? win(goals(selection, ft) > 0) : null;
    case "Aucun but":
      return win(total === 0);
    case "Sans encaisser":
      return selection === "1" || selection === "2" ? win(against(selection, ft) === 0) : null;
    case "Gagne sans encaisser":
      return selection === "1" || selection === "2" ? win(r === selection && against(selection, ft) === 0) : null;
    case "Marque dans les deux mi-temps":
      return (selection === "1" || selection === "2") && ht && second ? win(goals(selection, ht) > 0 && goals(selection, second) > 0) : null;
    case "Score exact":
      return selection === "Autre" ? null : win(selection === `${ft.h}-${ft.a}`);
    case "Score mi-temps":
      return ht ? win(selection === `${ht.h}-${ht.a}`) : null;
    case "Écart": {
      if (selection === "X") return win(r === "X");
      const [s, n] = selection.split(":");
      const d = Math.abs(ft.h - ft.a);
      return win(r === s && (n === "3+" ? d >= 3 : d === Number(n)));
    }
    case "Résultat + buts": {
      const [x, o] = selection.split("|");
      const g = ouHit(o ?? "", total);
      return g === null ? null : win(r === x && g);
    }
    case "Double chance + buts": {
      const [d, o] = selection.split("|");
      const g = ouHit(o ?? "", total);
      return g === null ? null : win(dcHit(d!, r) && g);
    }
    case "Résultat + les deux marquent": {
      const [x, b] = selection.split("|");
      return win(r === x && (ft.h > 0 && ft.a > 0) === (b === "Oui"));
    }
    default:
      return null;
  }
}
