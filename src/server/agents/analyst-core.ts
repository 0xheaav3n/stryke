import { z } from "zod";
import { VALUE_MIN_EV, kellyStake, type Candidate } from "./quant-engine";
import { plainPick } from "./plain";
import { VERDICTS, type Verdict } from "./analyst-report";

/**
 * L'analyste du Lab : un appel au modèle de langage, qui lit le dossier des faits vérifiés (calculés par l'application)
 * et conclut match par match : JOUER, PASSER ou ATTENDRE. L'application contrôle tout avant publication :
 * un pari « JOUER » doit être jouable (cote d'un bookmaker agréé en France, récente, probabilité du modèle,
 * écart modèle / marché borné, modèle plus optimiste que le marché, espérance d'au moins 3 %),
 * et tout chiffre écrit doit figurer dans le dossier.
 * Aucune cote ni probabilité ne vient du modèle de langage.
 */

export const MAX_ANALYST_MATCHES = 8;
/** Écart maximal entre la probabilité du modèle et celle du marché : au-delà, les données sont suspectes. */
export const MAX_MODEL_GAP = 0.12;
/**
 * Mise conseillée : quart de Kelly, plafonné à 2 % du capital suivi (plus l'avantage mesuré est grand, plus la mise
 * l'est, sans jamais dépasser 2 %). 0 sans avantage.
 */
export const stakeFor = (c: Pick<Candidate, "pFinal" | "odds">, capital: number) => kellyStake(c.pFinal, c.odds, capital);

export { VERDICTS };

/** Bookmaker agréé en France : les cotes britanniques (marchés étendus) sont affichées mais jamais jouées. */
export const isFrenchBook = (bookmaker: string) => !/\(UK\)\s*$/.test(bookmaker);

/* ------------------------------------------------------------------ prono du match */

/**
 * Le « pari de valeur » (playRefusal) est rare face aux marges des bookmakers français : avec 25 % de modèle, il faut
 * que le modèle dépasse le marché de 12 à 18 points sur un favori, alors qu'un écart de plus de 12 points est jugé suspect.
 * Le PRONO répond à une autre question : quel est le résultat le plus défendable de ce match ? Choisi par l'application,
 * il est toujours présenté comme tel (« sans avantage de prix mesuré ») avec une mise réduite et fixe.
 */
export const PRONO_STAKE_PCT = 0.005;
export const PRONO_MIN_P = 0.33;
export const PRONO_MIN_ODDS = 1.3;
export const PRONO_MAX_ODDS = 3.5;
/** Tolérance : le modèle peut être un peu moins optimiste que le marché, pas franchement contre. */
const PRONO_MODEL_TOLERANCE = 0.03;

export const pronoStake = (capital: number) => Math.round(capital * PRONO_STAKE_PCT * 100) / 100;

/** Raison pour laquelle un pari ne peut pas être le prono du match, ou null. */
export function pronoRefusal(c: Candidate): string | null {
  if (!isFrenchBook(c.bookmaker)) return "cote britannique";
  if (!c.fresh) return "cote trop ancienne";
  if (c.market === "Buteur") return "buteur : trop aléatoire pour un prono";
  if (c.odds < PRONO_MIN_ODDS || c.odds > PRONO_MAX_ODDS) return `cote hors de ${PRONO_MIN_ODDS.toFixed(2).replace(".", ",")} – ${PRONO_MAX_ODDS.toFixed(2).replace(".", ",")}`;
  if (c.pFinal < PRONO_MIN_P) return "chance inférieure à 33 %";
  if (c.pModel === null) return c.pMarket >= 0.5 ? null : "sans modèle, seul un favori net du marché est retenu";
  if (Math.abs(c.pModel - c.pMarket) > MAX_MODEL_GAP) return "modèle et marché trop éloignés";
  if (c.pModel < c.pMarket - PRONO_MODEL_TOLERANCE) return "le modèle contredit ce résultat";
  return null;
}

/**
 * Prono d'un match : le pari de valeur s'il y en a un, sinon le résultat le plus défendable — on privilégie le prix
 * le moins défavorable (espérance), puis la sécurité (chance). Null s'il n'y a aucune cote française exploitable.
 */
export function pickProno(cands: Candidate[]): Candidate | null {
  const value = cands.filter((c) => !playRefusal(c)).sort((a, b) => b.ev - a.ev)[0];
  if (value) return value;
  const ok = cands.filter((c) => !pronoRefusal(c));
  return ok.sort((a, b) => b.ev + 0.1 * b.pFinal - (a.ev + 0.1 * a.pFinal))[0] ?? null;
}

/** Cote minimale acceptable : celle en dessous de laquelle l'espérance passe sous le seuil de valeur (3 %). */
export const minOdds = (p: number) => Math.ceil(((1 + VALUE_MIN_EV) / p) * 100) / 100;

const pct = (p: number) => `${Math.round(p * 100)} %`;

/** Raison pour laquelle un pari ne peut pas être conseillé, ou null s'il est jouable. */
export function playRefusal(c: Candidate): string | null {
  if (!isFrenchBook(c.bookmaker)) return "cote d'un bookmaker britannique : non jouable en France";
  if (!c.fresh) return "cote trop ancienne";
  if (c.pModel === null) return "pas de probabilité du modèle pour ce pari";
  const gap = Math.abs(c.pModel - c.pMarket);
  if (gap > MAX_MODEL_GAP) return `écart de ${Math.round(gap * 100)} points entre le modèle et le marché : données à vérifier`;
  // La chance retenue est surtout celle du marché : sans un modèle plus optimiste, un « avantage » ne vient que
  // d'une cote un peu au-dessus des autres, pas d'une vraie valeur.
  if (c.pModel <= c.pMarket) return `le modèle (${pct(c.pModel)}) ne voit pas ce pari plus probable que le marché (${pct(c.pMarket)})`;
  if (c.ev < VALUE_MIN_EV) return `prix insuffisant : ${pct(c.pFinal)} de chance, la cote ${c.odds.toFixed(2).replace(".", ",")} en paie ${Math.round(100 / c.odds)} % (il faut 3 % d'avance)`;
  return null;
}

/**
 * Schéma JSON demandé au modèle, références du dossier en liste fermée : un match M# ou un candidat C# existant,
 * ou "" (aucun pari).
 */
export function analystSchemaFor(matchRefs: string[], candidateRefs: string[]) {
  const s = JSON.parse(JSON.stringify(analystJsonSchema));
  s.properties.matchs.items.properties.ref.enum = matchRefs;
  s.properties.matchs.items.properties.pari.enum = ["", ...candidateRefs];
  s.properties.alternative.enum = ["", ...candidateRefs];
  return s as object;
}

export const analystJsonSchema = {
  type: "object",
  properties: {
    resume: { type: "string" },
    idee: { type: "string" },
    alternative: { type: "string" },
    matchs: {
      type: "array",
      items: {
        type: "object",
        properties: {
          ref: { type: "string" },
          verdict: { type: "string", enum: [...VERDICTS] },
          titre: { type: "string" },
          contexte: { type: "string" },
          contradiction: { type: "string" },
          prix: { type: "string" },
          pari: { type: "string" },
          attente: { type: "string" },
          conclusion: { type: "string" },
        },
      },
    },
  },
} as const;

export const AnalystOutput = z.object({
  resume: z.string().default(""),
  idee: z.string().default(""),
  alternative: z.string().default(""),
  matchs: z
    .array(
      z.object({
        ref: z.string(),
        verdict: z.string().default("PASSER"),
        titre: z.string().default(""),
        contexte: z.string().default(""),
        contradiction: z.string().default(""),
        prix: z.string().default(""),
        pari: z.string().default(""),
        attente: z.string().default(""),
        conclusion: z.string().default(""),
      }),
    )
    .default([]),
});
export type AnalystOutput = z.infer<typeof AnalystOutput>;

export interface CheckedMatch {
  ref: string;
  verdict: Verdict;
  titre: string;
  contexte: string;
  contradiction: string;
  prix: string;
  attente: string;
  conclusion: string;
  pick: Candidate | null;
}

/** Problème de cohérence relevé dans la réponse du modèle (bloque la publication du match concerné). */
export interface Issue {
  ref: string;
  problem: string;
  /** défaut de rédaction : redemandé une fois, sans bloquer la publication */
  soft?: boolean;
}

const refOf = (s: string, letter: "C" | "M") => new RegExp(`\\b${letter}\\d+\\b`, "i").exec(s)?.[0]?.toUpperCase() ?? null;
const clean = (s: string, n = 280) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

/** Nombres écrits dans un texte, normalisés (virgule décimale, sans zéros superflus). */
export function numbersIn(text: string): string[] {
  return (text.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => {
    const v = n.replace(".", ",");
    return v.includes(",") ? v.replace(/,?0+$/, "") || "0" : String(Number(v));
  });
}

/** Nombres du texte absents du dossier (les petits entiers 0 à 3, d'usage courant, sont tolérés). */
export function unknownNumbers(text: string, dossier: string): string[] {
  const known = new Set(numbersIn(dossier));
  return [...new Set(numbersIn(text).filter((n) => !known.has(n) && !(/^\d$/.test(n) && Number(n) <= 3)))];
}

/**
 * Contrôle de la réponse du modèle avant publication :
 * - références existantes, un avis par match ;
 * - « JOUER » exige un pari du match qui passe `playRefusal` ;
 * - chaque chiffre écrit doit se trouver dans la partie du dossier consacrée à ce match (sinon : chiffre inventé ou
 *   recalculé, publication bloquée) ;
 * - codes internes (C12, M3) remplacés par le pari ou le match en clair.
 * Renvoie les matchs contrôlés et la liste des problèmes (vide si tout est cohérent).
 */
export function checkAnalysis(
  out: AnalystOutput,
  candidates: Candidate[],
  matchRefs: string[],
  ctx: { labels: Record<string, string>; sections: Record<string, string>; header: string },
) {
  const byRef = new Map(candidates.map((c) => [c.ref, c]));
  const plain = (t: string) =>
    t
      .replace(/\s*\((C\d+|M\d+)\)/g, "")
      .replace(/\b(M\d+)\b/g, (_, r: string) => ctx.labels[r] ?? "ce match")
      .replace(/\b(C\d+)\b/g, (_, r: string) => (byRef.get(r) ? plainPick(byRef.get(r)!) : "ce pari"));
  const issues: Issue[] = [];
  const seen = new Set<string>();
  const matches: CheckedMatch[] = [];
  for (const m of out.matchs) {
    const ref = refOf(m.ref, "M");
    if (!ref || !matchRefs.includes(ref) || seen.has(ref)) continue;
    seen.add(ref);
    const verdict: Verdict = (VERDICTS as readonly string[]).includes(m.verdict) ? (m.verdict as Verdict) : "PASSER";
    const cRef = m.pari ? refOf(m.pari, "C") : null;
    const c = cRef ? byRef.get(cRef) : undefined;
    const pick = c && c.matchRef === ref ? c : null;
    const texts = {
      titre: clean(plain(m.titre), 90),
      contexte: clean(plain(m.contexte)),
      contradiction: clean(plain(m.contradiction)),
      prix: clean(plain(m.prix)),
      attente: clean(plain(m.attente), 200),
      conclusion: clean(plain(m.conclusion), 200),
    };
    if (verdict === "JOUER") {
      if (!pick) issues.push({ ref, problem: "verdict JOUER sans pari du match" });
      else {
        const no = playRefusal(pick);
        if (no) issues.push({ ref, problem: `verdict JOUER sur un pari non jouable (${plainPick(pick)} : ${no})` });
      }
    }
    if (verdict === "ATTENDRE" && !texts.attente) issues.push({ ref, problem: "verdict ATTENDRE sans l'information qui décidera" });
    if (!/\d/.test(texts.contradiction)) issues.push({ ref, problem: "contradiction sans argument chiffré tiré du dossier", soft: true });
    if (matches.some((x) => x.titre && x.titre === texts.titre)) issues.push({ ref, problem: "titre identique à celui d'un autre match", soft: true });
    const written = Object.values(texts).join(" ");
    const extra = unknownNumbers(written, `${ctx.header}\n${ctx.sections[ref] ?? ""}`);
    if (extra.length) issues.push({ ref, problem: `chiffre${extra.length > 1 ? "s" : ""} absent${extra.length > 1 ? "s" : ""} du dossier : ${extra.slice(0, 4).join(", ")}` });
    matches.push({ ref, verdict, ...texts, pick: verdict === "JOUER" ? pick : pick && !playRefusal(pick) ? pick : null });
  }
  for (const r of matchRefs) if (!seen.has(r)) issues.push({ ref: r, problem: "match non analysé" });
  matches.sort((a, b) => matchRefs.indexOf(a.ref) - matchRefs.indexOf(b.ref));
  const altRef = out.alternative ? refOf(out.alternative, "C") : null;
  const alt = altRef ? byRef.get(altRef) : undefined;
  return {
    resume: clean(plain(out.resume), 400),
    idee: clean(plain(out.idee), 300),
    alternative: alt && !playRefusal(alt) ? alt : null,
    matches,
    issues,
  };
}

/** Billet du jour : uniquement les verdicts JOUER dont le pari est jouable (au moins 3 % d'avance, avec l'accord du modèle). */
export function ticketOf(matches: CheckedMatch[], blocked: Set<string>) {
  return matches.filter((m) => m.verdict === "JOUER" && m.pick && !playRefusal(m.pick) && !blocked.has(m.ref)).map((m) => m.pick!);
}
