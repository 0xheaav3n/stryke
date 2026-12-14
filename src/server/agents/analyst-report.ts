import type { ScanPost } from "./scan";

/** Rapport de l'analyste du Lab, enregistré comme message de l'analyse et lu par la page (aucun code serveur ici). */
export const ANALYST_PREFIX = "[[analyse]]";
export const CONFIDENCE = ["forte", "moyenne", "faible"] as const;

export interface ReportPick {
  ref: string;
  label: string;
  market: string;
  selection: string;
  odds: number;
  p: number;
  ev: number;
  /** le pari a passé le contrôle de l'application (chance et prix) */
  ok: boolean;
}
export interface ReportMatch {
  ref: string;
  matchId: string;
  label: string;
  competition: string;
  kickoff: string;
  home: ScanPost["home"];
  away: ScanPost["away"];
  /** le match a des cotes Betclic (sinon : analyse seule, rien à jouer) */
  betclic: boolean;
  fiche: ScanPost | null;
  facts: string[];
  avis: string;
  confiance: (typeof CONFIDENCE)[number];
  raisons: string[];
  risque: string;
  pick: ReportPick | null;
}
export interface AnalystReport {
  v: 1;
  resume: string;
  matches: ReportMatch[];
  notes: string[];
}

/** Rapport d'une analyse (message de l'analyste), ou null pour une ancienne discussion. */
export function readReport(content: string): AnalystReport | null {
  if (!content.startsWith(ANALYST_PREFIX)) return null;
  try {
    const r = JSON.parse(content.slice(ANALYST_PREFIX.length)) as AnalystReport;
    return r?.v === 1 && Array.isArray(r.matches) ? r : null;
  } catch {
    return null;
  }
}
