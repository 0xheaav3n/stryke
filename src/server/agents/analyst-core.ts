import { z } from "zod";
import type { Candidate } from "./quant-engine";
import { legPick } from "@/features/bankroll/combo";

/**
 * L'analyste du Lab : un seul appel au modèle de langage pour tous les matchs du jour.
 * Le modèle lit le dossier (données réelles calculées par l'application) et choisit ; l'application contrôle :
 * chaque pari doit être un candidat C# coté chez Betclic, assez probable et à un prix correct, sinon il est écarté.
 * Aucune cote ni probabilité ne vient du modèle.
 */

export const MAX_ANALYST_MATCHES = 16;

/** Contrôle des simples : chance minimale et rentabilité minimale (la marge Betclic rend souvent l'espérance un peu négative). */
export const SINGLE_MIN_P = 0.5;
export const SINGLE_MIN_EV = -0.08;
/** Contrôle des combinés : chaque pari doit être solide, et l'ensemble garder une chance raisonnable. */
export const COMBO_LEG_MIN_P = 0.55;
export const COMBO_LEG_MIN_EV = -0.08;
export const COMBO_MIN_P = 0.2;
export const MAX_SINGLES = 6;
export const MAX_COMBOS = 3;

import { CONFIDENCE } from "./analyst-report";
export { CONFIDENCE };

/**
 * Schéma JSON demandé au modèle, avec les références du dossier en liste fermée : le modèle ne peut citer
 * qu'un match M# ou un candidat C# existant (ou "" pour « rien à jouer »).
 */
export function analystSchemaFor(matchRefs: string[], candidateRefs: string[]) {
  const s = JSON.parse(JSON.stringify(analystJsonSchema));
  const cands = candidateRefs.length ? candidateRefs : ["C0"];
  s.properties.matchs.items.properties.ref.enum = matchRefs;
  s.properties.matchs.items.properties.pari.enum = ["", ...candidateRefs];
  s.properties.simples.items.properties.pari.enum = cands;
  s.properties.combines.items.properties.paris.items.enum = cands;
  return s as object;
}

export const analystJsonSchema = {
  type: "object",
  properties: {
    resume: { type: "string", description: "La journée en 2 phrases : ce qui ressort, où est la valeur." },
    matchs: {
      type: "array",
      items: {
        type: "object",
        properties: {
          ref: { type: "string", description: "M1, M2… exactement comme dans le dossier" },
          avis: { type: "string", description: "Ton analyse du match en 1 à 2 phrases simples" },
          pari: { type: "string", description: "Le candidat C# que tu retiens pour ce match, ou une chaîne vide si rien n'est jouable" },
          confiance: { type: "string", enum: [...CONFIDENCE] },
          raisons: { type: "array", items: { type: "string" }, description: "2 ou 3 raisons courtes, chiffrées avec le dossier" },
          risque: { type: "string", description: "Ce qui peut faire perdre le pari, en une phrase" },
        },
      },
    },
    simples: {
      type: "array",
      items: { type: "object", properties: { pari: { type: "string" }, pourquoi: { type: "string" } } },
    },
    combines: {
      type: "array",
      items: { type: "object", properties: { paris: { type: "array", items: { type: "string" } }, pourquoi: { type: "string" } } },
    },
  },
} as const;

export const AnalystOutput = z.object({
  resume: z.string().default(""),
  matchs: z
    .array(
      z.object({
        ref: z.string(),
        avis: z.string().default(""),
        pari: z.string().default(""),
        confiance: z.string().default("moyenne"),
        raisons: z.array(z.string()).default([]),
        risque: z.string().default(""),
      }),
    )
    .default([]),
  simples: z.array(z.object({ pari: z.string(), pourquoi: z.string().default("") })).default([]),
  combines: z.array(z.object({ paris: z.array(z.string()), pourquoi: z.string().default("") })).default([]),
});
export type AnalystOutput = z.infer<typeof AnalystOutput>;

export interface CheckedMatch {
  ref: string;
  avis: string;
  pick: Candidate | null;
  confiance: (typeof CONFIDENCE)[number];
  raisons: string[];
  risque: string;
}
export interface CheckedSingle {
  c: Candidate;
  why: string;
}
export interface CheckedCombo {
  legs: Candidate[];
  why: string;
  odds: number;
  p: number;
  ev: number;
}

const refOf = (s: string) => /\bC\d+\b/i.exec(s)?.[0]?.toUpperCase() ?? null;
const clean = (s: string, n = 280) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

/** Raison d'un refus par le contrôle, ou null si le pari passe. */
export function singleRefusal(c: Candidate): string | null {
  if (c.pFinal < SINGLE_MIN_P) return `trop peu probable (${Math.round(c.pFinal * 100)} %)`;
  if (c.ev < SINGLE_MIN_EV) return "cote Betclic trop basse pour le risque";
  return null;
}
function legRefusal(c: Candidate): string | null {
  if (c.pFinal < COMBO_LEG_MIN_P) return `pas assez sûr pour un combiné (${Math.round(c.pFinal * 100)} %)`;
  if (c.ev < COMBO_LEG_MIN_EV) return "cote Betclic trop basse pour le risque";
  return null;
}

/**
 * Contrôle de la réponse du modèle : références existantes, paris cotés chez Betclic, seuils de chance et de prix,
 * un pari par match dans les simples, matchs différents dans un combiné. Les écarts sont expliqués dans `notes`.
 */
export function checkAnalysis(out: AnalystOutput, candidates: Candidate[], matchRefs: string[], matchLabels: Record<string, string> = {}) {
  const byRef = new Map(candidates.map((c) => [c.ref, c]));
  // codes internes (C12, M3) qui auraient fui dans les textes : remplacés par le pari ou le match en clair
  const plain = (t: string) =>
    t
      .replace(/\s*\((C\d+|M\d+)\)/g, "")
      .replace(/\b(M\d+)\b/g, (_, r: string) => matchLabels[r] ?? "ce match")
      .replace(/\b(C\d+)\b/g, (_, r: string) => (byRef.get(r) ? legPick(byRef.get(r)!.matchLabel, byRef.get(r)!.market, byRef.get(r)!.selection) : "ce pari"));
  out = {
    ...out,
    resume: plain(out.resume),
    matchs: out.matchs.map((m) => ({ ...m, avis: plain(m.avis), raisons: m.raisons.map(plain), risque: plain(m.risque) })),
    simples: out.simples.map((x) => ({ ...x, pourquoi: plain(x.pourquoi) })),
    combines: out.combines.map((x) => ({ ...x, pourquoi: plain(x.pourquoi) })),
  };
  const label = (c: Candidate) => `${c.matchLabel} : ${c.market} « ${c.selection} »`;
  const notes: string[] = [];

  const seenMatch = new Set<string>();
  const matches: CheckedMatch[] = [];
  for (const m of out.matchs) {
    const ref = /\bM\d+\b/i.exec(m.ref)?.[0]?.toUpperCase();
    if (!ref || !matchRefs.includes(ref) || seenMatch.has(ref)) continue;
    seenMatch.add(ref);
    const cRef = m.pari ? refOf(m.pari) : null;
    const c = cRef ? byRef.get(cRef) : undefined;
    matches.push({
      ref,
      avis: clean(m.avis, 400),
      pick: c && c.matchRef === ref ? c : null,
      confiance: (CONFIDENCE as readonly string[]).includes(m.confiance) ? (m.confiance as CheckedMatch["confiance"]) : "moyenne",
      raisons: m.raisons.map((r) => clean(r, 200)).filter(Boolean).slice(0, 3),
      risque: clean(m.risque, 240),
    });
  }
  matches.sort((a, b) => matchRefs.indexOf(a.ref) - matchRefs.indexOf(b.ref));

  const singles: CheckedSingle[] = [];
  const singleMatches = new Set<string>();
  for (const s of out.simples) {
    const cRef = refOf(s.pari);
    const c = cRef ? byRef.get(cRef) : undefined;
    if (!c) continue;
    if (singleMatches.has(c.matchId)) continue;
    const no = singleRefusal(c);
    if (no) {
      notes.push(`Simple écarté par le contrôle : ${label(c)}, ${no}.`);
      continue;
    }
    singleMatches.add(c.matchId);
    singles.push({ c, why: clean(s.pourquoi) });
    if (singles.length >= MAX_SINGLES) break;
  }

  const combos: CheckedCombo[] = [];
  const comboKeys = new Set<string>();
  for (const k of out.combines) {
    const legs: Candidate[] = [];
    let refused: string | null = null;
    for (const r of k.paris) {
      const cRef = refOf(r);
      const c = cRef ? byRef.get(cRef) : undefined;
      if (!c || legs.some((l) => l.matchId === c.matchId || l.ref === c.ref)) continue;
      const no = legRefusal(c);
      if (no) {
        refused = `${label(c)}, ${no}`;
        break;
      }
      legs.push(c);
    }
    if (refused) {
      notes.push(`Combiné écarté par le contrôle : ${refused}.`);
      continue;
    }
    if (legs.length < 2) continue;
    const used = legs.slice(0, 3);
    const key = used.map((l) => l.ref).sort().join("+");
    if (comboKeys.has(key)) continue;
    const odds = Math.round(used.reduce((a, l) => a * l.odds, 1) * 100) / 100;
    const p = used.reduce((a, l) => a * l.pFinal, 1);
    if (p < COMBO_MIN_P) {
      notes.push(`Combiné écarté par le contrôle : ${used.map(label).join(" + ")}, chance d'ensemble trop faible (${Math.round(p * 100)} %).`);
      continue;
    }
    comboKeys.add(key);
    combos.push({ legs: used, why: clean(k.pourquoi), odds, p, ev: p * odds - 1 });
    if (combos.length >= MAX_COMBOS) break;
  }
  combos.sort((a, b) => b.p - a.p);
  return { resume: clean(out.resume, 500), matches, singles, combos, notes };
}

/** Niveau d'un combiné d'après sa chance d'ensemble (étiquette du billet). */
export function comboTier(p: number): "PRUDENT" | "EQUILIBRE" | "AUDACIEUX" {
  return p >= 0.4 ? "PRUDENT" : p >= 0.28 ? "EQUILIBRE" : "AUDACIEUX";
}
