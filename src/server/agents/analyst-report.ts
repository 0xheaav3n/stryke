import type { ScanPost } from "./scan";

/** Rapport de l'analyste du Lab, enregistré comme message de l'analyse et lu par la page (aucun code serveur ici). */
export const ANALYST_PREFIX = "[[analyse]]";
export const CONFIDENCE = ["forte", "moyenne", "faible"] as const;
export const VERDICTS = ["JOUER", "PASSER", "ATTENDRE"] as const;
export type Verdict = (typeof VERDICTS)[number];

/* ------------------------------------------------------------ version 1 (billet Betclic, conservée pour l'historique) */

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

/* ------------------------------------------------------------ version 2 (verdicts JOUER / PASSER / ATTENDRE) */

/** Pari évalué : cote d'un bookmaker, heure du relevé, probabilités et prix minimal. */
export interface ReportBet {
  ref: string;
  label: string;
  market: string;
  selection: string;
  odds: number;
  bookmaker: string;
  /** bookmaker agréé en France */
  fr: boolean;
  fetchedAt: string | null;
  p: number;
  pMarket: number;
  pModel: number | null;
  ev: number;
  minOdds: number;
  /** raison pour laquelle le pari n'est pas jouable, ou null */
  refusal: string | null;
}
export interface DataSection {
  title: string;
  lines: string[];
}
export interface ReportMatchV2 {
  ref: string;
  matchId: string;
  label: string;
  competition: string;
  kickoff: string;
  home: ScanPost["home"];
  away: ScanPost["away"];
  verdict: Verdict;
  titre: string;
  contexte: string;
  contradiction: string;
  prix: string;
  attente: string;
  conclusion: string;
  pick: ReportBet | null;
  /** mise conseillée (quart de Kelly, 2 % du capital suivi au plus) quand le verdict est JOUER */
  stake: number | null;
  /** prono du match choisi par l'application (absent des anciens rapports) et sa mise réduite */
  prono?: ReportBet | null;
  pronoStake?: number | null;
  /** publication bloquée par le contrôle de cohérence, avec la raison */
  blocked: string | null;
  /** panneau « données » replié : les chiffres du dossier */
  data: DataSection[];
  /** paris évalués pour ce match (meilleurs prix), pour le panneau données */
  bets: ReportBet[];
}
export interface AnalystReportV2 {
  v: 2;
  kind: "daily" | "match";
  createdAt: string;
  resume: string;
  /** idée de l'utilisateur (analyse d'un match) et avis de l'analyste */
  idea: { label: string; bet: ReportBet | null; avis: string; alternative: ReportBet | null } | null;
  capital: number;
  matches: ReportMatchV2[];
  notes: string[];
}

/** Rapport d'une analyse (message de l'analyste), ou null pour une ancienne discussion. */
export function readReport(content: string): AnalystReport | AnalystReportV2 | null {
  if (!content.startsWith(ANALYST_PREFIX)) return null;
  try {
    const r = JSON.parse(content.slice(ANALYST_PREFIX.length)) as AnalystReport | AnalystReportV2;
    return (r?.v === 1 || r?.v === 2) && Array.isArray(r.matches) ? r : null;
  } catch {
    return null;
  }
}
