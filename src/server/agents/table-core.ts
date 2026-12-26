import { z } from "zod";
import { isFrenchBook, unknownNumbers } from "./analyst-core";
import { CONFIDENCE, type PriceTag, type TableVoice, type VoiceId } from "./analyst-report";
import { plainPick } from "./plain";
import type { Candidate, Curves, MatchIn } from "./quant-engine";
import { calibrate } from "./calibration";
import { byFamily, catalogue, fitLambdas, keyOf, marketTargets, unpricedOptions, type CatEntry } from "./catalogue";
import type { CatalogueFamily } from "./analyst-report";
import { legPick } from "@/features/bankroll/combo";

/*
 * Table des consultants (rapport v3) : règles pures, testables.
 * Le bon sens football choisit le pronostic ; les chiffres l'éclairent (Atlas, Vector) sans le bloquer.
 * Seules limites : une cote française, et pas de cote ridicule (sous 1,20).
 */

/** En dessous, la cote ne rapporte presque rien pour le risque pris : jamais proposée. */
export const ODDS_FLOOR = 1.2;
/** Matchs par appel à l'IA (taille du dossier, limites de l'IA gratuite). */
export const TABLE_BATCH = 3;
/** Paris cotés proposés à la table par match (s'y ajoutent jusqu'à 6 options du catalogue sans cote). */
export const MENU_SIZE = 8;
/** Options du catalogue sans cote présentées à la table. */
export const UNPRICED_SIZE = 6;
/** Pronostics au plus par match : le principal et deux autres. */
export const MAX_PICKS = 3;
/** Plafond de sécurité d'une analyse du jour. */
export const MAX_TABLE_MATCHES = 48;

/** Paris présentés aux consultants pour un match : cotes françaises au-dessus du plancher, marchés variés. */
export function menuOf(cands: Candidate[], matchRef: string): Candidate[] {
  const ok = cands.filter((c) => c.matchRef === matchRef && isFrenchBook(c.bookmaker) && c.odds >= ODDS_FLOOR);
  const sorted = ok.slice().sort((a, b) => b.pFinal - a.pFinal);
  // d'abord le plus probable de chaque marché, puis le reste par chance décroissante
  const markets = new Set<string>();
  const lead: Candidate[] = [];
  for (const c of sorted)
    if (!markets.has(c.market)) {
      markets.add(c.market);
      lead.push(c);
    }
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const c of [...lead, ...sorted]) {
    if (seen.has(c.ref)) continue;
    seen.add(c.ref);
    out.push(c);
    if (out.length >= MENU_SIZE) break;
  }
  return out;
}

/** Le prix, en une phrase claire, calculée par l'application (voix de Vector) : il informe, il ne tranche pas. */
export function priceOf(c: Pick<Candidate, "odds" | "pFinal" | "unpriced">): { tag: PriceTag | null; text: string } {
  if (c.unpriced)
    return {
      tag: null,
      text: `Pas de cote relevée pour ce pari : nos chiffres lui donnent ${Math.round(c.pFinal * 100)}\u00a0% de chances. Il vaut le coup si ton bookmaker paie au moins ${c.odds.toFixed(2).replace(".", ",")}.`,
    };
  const paid = 1 / c.odds;
  const diff = c.pFinal - paid;
  const p = `${Math.round(c.pFinal * 100)}\u00a0%`;
  const q = `${Math.round(paid * 100)}\u00a0%`;
  const o = c.odds.toFixed(2).replace(".", ",");
  if (diff >= 0.03) return { tag: "bonne", text: `Bonne cote : à ${o}, le bookmaker compte ${q} de chances, nos chiffres en voient ${p}.` };
  if (diff > -0.03) return { tag: "juste", text: `Cote juste : à ${o}, le bookmaker compte ${q} de chances, nos chiffres ${p}. Le contexte fait la différence.` };
  return { tag: "basse", text: `Cote un peu basse : à ${o}, le bookmaker compte ${q} de chances, nos chiffres seulement ${p}. À toi de juger si le contexte le vaut.` };
}

/** Pronostic de repli, si les consultants n'en donnent pas : le résultat le plus probable entre 1,30 et 3,50. */
export function fallbackPick(menu: Candidate[]): Candidate | null {
  return menu.filter((c) => !c.unpriced && c.odds >= 1.3 && c.odds <= 3.5 && c.market !== "Buteur").sort((a, b) => b.pFinal - a.pFinal)[0] ?? null;
}

export function tableSchemaFor(matchRefs: string[], candidateRefs: string[]) {
  const text = { type: "string" };
  return {
    type: "object",
    properties: {
      matchs: {
        type: "array",
        items: {
          type: "object",
          properties: {
            ref: { type: "string", enum: matchRefs },
            pari: { type: "string", enum: ["", ...candidateRefs] },
            autres: { type: "array", items: { type: "string", enum: candidateRefs }, maxItems: MAX_PICKS - 1 },
            confiance: { type: "string", enum: [...CONFIDENCE] },
            scout: text,
            atlas: text,
            ghost: text,
            oracle: text,
          },
          required: ["ref", "pari", "autres", "confiance", "scout", "atlas", "ghost", "oracle"],
        },
      },
    },
    required: ["matchs"],
  };
}

export const TableOutput = z.object({
  matchs: z
    .array(
      z.object({
        ref: z.string(),
        pari: z.string().default(""),
        autres: z.array(z.string()).default([]),
        confiance: z.string().default("moyenne"),
        scout: z.string().default(""),
        atlas: z.string().default(""),
        ghost: z.string().default(""),
        oracle: z.string().default(""),
      }),
    )
    .default([]),
});
export type TableOutput = z.infer<typeof TableOutput>;

export interface TableChecked {
  ref: string;
  pick: Candidate | null;
  /** autres pronostics (au plus 2), d'autres marchés que le principal */
  extras: Candidate[];
  confiance: (typeof CONFIDENCE)[number];
  /** voix des consultants (sans Vector, ajouté par l'application) */
  voices: TableVoice[];
  /** phrases retirées : un chiffre absent du dossier */
  dropped: number;
}

const tidy = (s: string, n = 240) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

/**
 * Contrôle d'une réponse de la table : pari du bon match et au-dessus du plancher, codes remplacés par le texte clair,
 * toute phrase qui cite un chiffre absent du dossier de ce match est retirée (jamais de chiffre inventé publié).
 */
export function checkTable(out: TableOutput, menus: Map<string, Candidate[]>, ctx: { labels: Record<string, string>; sections: Record<string, string> }): TableChecked[] {
  const all = new Map([...menus.values()].flat().map((c) => [c.ref, c]));
  const plain = (t: string) =>
    t
      .replace(/\s*\((C\d+|M\d+)\)/g, "")
      .replace(/\b(M\d+)\b/g, (_, r: string) => ctx.labels[r] ?? "ce match")
      .replace(/\b(C\d+)\b/g, (_, r: string) => (all.get(r) ? plainPick(all.get(r)!) : "ce pari"));
  const res: TableChecked[] = [];
  for (const m of out.matchs) {
    const ref = /\bM\d+\b/i.exec(m.ref)?.[0]?.toUpperCase();
    if (!ref || !menus.has(ref) || res.some((x) => x.ref === ref)) continue;
    const cRef = /\bC\d+\b/i.exec(m.pari)?.[0]?.toUpperCase();
    const c = cRef ? all.get(cRef) : undefined;
    const valid = (x: Candidate | undefined): x is Candidate => !!x && x.matchRef === ref && x.odds >= ODDS_FLOOR;
    const asked = [m.pari, ...m.autres].map((r) => /\bC\d+\b/i.exec(r)?.[0]?.toUpperCase()).map((r) => (r ? all.get(r) : undefined));
    // le principal d'abord ; s'il manque, la première autre option devient le principal
    const picks: Candidate[] = [];
    for (const x of [c, ...asked.slice(1)])
      if (valid(x) && !picks.some((p) => p.ref === x.ref || p.market === x.market) && picks.length < MAX_PICKS) picks.push(x);
    const pick = picks[0] ?? null;
    const extras = picks.slice(1);
    const confiance = (CONFIDENCE as readonly string[]).includes(m.confiance) ? (m.confiance as TableChecked["confiance"]) : "moyenne";
    let dropped = 0;
    const voices: TableVoice[] = [];
    const add = (id: VoiceId, raw: string) => {
      const text = tidy(plain(raw));
      if (!text) return;
      if (unknownNumbers(text, ctx.sections[ref] ?? "").length) {
        dropped++;
        return;
      }
      voices.push({ id, text });
    };
    add("SCOUT", m.scout);
    add("DATA_SCIENTIST", m.atlas);
    add("CONTRARIAN", m.ghost);
    add("CHAIRMAN", m.oracle);
    res.push({ ref, pick, extras, confiance, voices, dropped });
  }
  return res;
}

/**
 * Catalogue d'un match : toutes les probabilités d'avant-match (grille de scores calée sur les cotes, sinon sur le
 * modèle de buts), les options sans cote à présenter à la table, et un résumé lisible pour le dossier.
 */
export function catalogueOf(m: MatchIn, cands: Candidate[], firstRef: number, cal?: Curves) {
  const t = marketTargets(m.odds);
  const lambdas = t ? { ...fitLambdas(t), source: "marché" as const } : m.model ? { home: m.model.lambdaHome, away: m.model.lambdaAway, source: "modèle" as const } : null;
  if (!lambdas) return null;
  // probabilités corrigées par le calibrage (courbe « modèle » si la grille vient du modèle de buts seul)
  const curve = cal ? (lambdas.source === "marché" ? cal.market : cal.model) : null;
  const entries = curve ? catalogue(lambdas.home, lambdas.away).map((e) => ({ ...e, p: calibrate(e.p, curve) })) : catalogue(lambdas.home, lambdas.away);
  const mine = cands.filter((c) => c.matchRef === m.ref && isFrenchBook(c.bookmaker));
  const priced = new Map(mine.map((c) => [keyOf(c), c]));
  const options: Candidate[] = unpricedOptions(entries, new Set(priced.keys()), UNPRICED_SIZE).map((e, i) => {
    const fair = Math.ceil((1 / e.p) * 100) / 100;
    return {
      ref: `C${firstRef + i}`,
      matchRef: m.ref,
      matchId: m.id,
      matchLabel: m.label,
      competition: m.competition,
      market: e.market,
      selection: e.selection,
      odds: fair,
      bookmaker: "cote à vérifier",
      winamax: null,
      books: null,
      pMarket: e.p,
      pModel: e.p,
      pFinal: e.p,
      ev: 0,
      value: false,
      fresh: true,
      margin: 0,
      unpriced: true,
    };
  });
  const label = (e: CatEntry) => legPick(m.label, e.market, e.selection);
  const pc = (p: number) => `${Math.round(p * 100)} %`;
  const families: CatalogueFamily[] = byFamily(entries).map((f) => ({
    family: f.family,
    items: f.items.map((e) => ({ label: label(e), market: e.market, selection: e.selection, p: Math.round(e.p * 1000) / 1000, odds: priced.get(keyOf(e))?.odds ?? null })),
  }));
  // pour le dossier : les trois sélections les plus probables de chaque famille (hors certitudes au-dessus de 90 %)
  const lines = byFamily(entries).map(
    (f) =>
      `${f.family} : ${f.items
        .filter((e) => e.p <= 0.9)
        .sort((a, b) => b.p - a.p)
        .slice(0, 3)
        .map((e) => `${label(e)} ${pc(e.p)}`)
        .join(" ; ")}`,
  );
  return { lambdas, options, families, lines: [`buts attendus ${m.home} ${lambdas.home.toFixed(2).replace(".", ",")}, ${m.away} ${lambdas.away.toFixed(2).replace(".", ",")} (calés sur ${lambdas.source === "marché" ? "les cotes" : "le modèle de buts"})`, ...lines] };
}
