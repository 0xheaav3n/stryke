import { isFrenchBook, pickProno, playRefusal } from "./analyst-core";
import type { ReportBet, ReportMatchV2 } from "./analyst-report";
import type { Candidate } from "./quant-engine";

/**
 * Scan complet du jour : chaque match des ligues suivies, aucun caché. Un verdict par match, calculé par
 * l'application (jamais par l'IA), ou repris de l'analyste quand il a étudié le match.
 *  - JOUER / ATTENDRE / PASSER : verdicts de l'analyste, ou PASSER calculé (avec sa raison) ;
 *  - A_VERIFIER : une avance de prix mesurée que l'analyste n'a pas encore contredite : jamais misée en l'état ;
 *  - EN_COURS / TERMINE : un match commencé n'est jamais proposé avant-match.
 */
export type ScanVerdict = "JOUER" | "A_VERIFIER" | "ATTENDRE" | "PASSER" | "EN_COURS" | "TERMINE";

/** Délai avant le coup d'envoi en dessous duquel un match n'est plus proposé. */
export const SCAN_CUTOFF_MS = 5 * 60_000;

export interface ScanRowCore {
  verdict: ScanVerdict;
  /** le pari étudié : celui de l'analyste, sinon l'angle calculé (prono) — information, pas un conseil */
  angle: ReportBet | null;
  /** une phrase en français courant */
  reason: string;
  /** mise conseillée (seulement JOUER, venue de l'analyse) */
  stake: number | null;
  analysed: boolean;
}

const pct = (p: number) => `${Math.round(p * 100)} %`;

/** Fourchette de chance : du plus prudent au plus optimiste entre marché, modèle et chance retenue. */
export function probRange(b: Pick<ReportBet, "p" | "pMarket" | "pModel">): [number, number] {
  const xs = [b.p, b.pMarket, ...(b.pModel !== null ? [b.pModel] : [])];
  let lo = Math.min(...xs);
  let hi = Math.max(...xs);
  // jamais une fausse précision : au moins 4 points d'écart
  if (hi - lo < 0.04) {
    const mid = (hi + lo) / 2;
    lo = mid - 0.02;
    hi = mid + 0.02;
  }
  return [Math.max(0, lo), Math.min(1, hi)];
}

export const formatRange = ([lo, hi]: [number, number]) => `${Math.round(lo * 100)} à ${Math.round(hi * 100)} %`;

/** Verdict calculé d'un match que l'analyste n'a pas étudié. */
export function computeScanRow(
  m: { status: string; kickoff: Date },
  cands: Candidate[],
  now: Date,
  toBet: (c: Candidate) => ReportBet,
): ScanRowCore {
  const base = { stake: null, analysed: false };
  if (m.status === "FINISHED") return { ...base, verdict: "TERMINE", angle: null, reason: "Match terminé." };
  if (m.status === "POSTPONED" || m.status === "CANCELLED") return { ...base, verdict: "PASSER", angle: null, reason: "Match reporté ou annulé." };
  if (m.status === "LIVE" || m.kickoff.getTime() <= now.getTime() + SCAN_CUTOFF_MS)
    return { ...base, verdict: "EN_COURS", angle: null, reason: "Match commencé ou imminent : il n'est plus proposé avant le coup d'envoi." };
  const fr = cands.filter((c) => isFrenchBook(c.bookmaker));
  if (!fr.length)
    return { ...base, verdict: "PASSER", angle: null, reason: cands.length ? "Seules des cotes britanniques sont disponibles : non jouable en France." : "Cotes indisponibles pour ce match : rien ne peut être évalué." };
  const stale = fr.every((c) => !c.fresh);
  if (stale) return { ...base, verdict: "PASSER", angle: null, reason: "Cotes trop anciennes : elles seront relues avant toute proposition." };
  const value = fr.filter((c) => !playRefusal(c)).sort((a, b) => b.ev - a.ev)[0];
  if (value)
    return {
      ...base,
      verdict: "A_VERIFIER",
      angle: toBet(value),
      reason: "La cote paie plus que la chance estimée. À faire vérifier par l'analyste (contexte et contradiction) avant toute mise.",
    };
  const prono = pickProno(fr);
  if (prono) {
    const why = playRefusal(prono) ?? "prix insuffisant";
    return { ...base, verdict: "PASSER", angle: toBet(prono), reason: `Pas de pari : ${why}.` };
  }
  const top = fr.slice().sort((a, b) => b.pFinal - a.pFinal)[0]!;
  return { ...base, verdict: "PASSER", angle: toBet(top), reason: `Pas de pari : aucun résultat assez défendable à ces cotes (le plus probable, ${pct(top.pFinal)}, ne paie pas assez).` };
}

/** Verdict repris d'une analyse de l'analyste. */
export function analysedScanRow(r: ReportMatchV2, now: Date): ScanRowCore {
  const started = new Date(r.kickoff).getTime() <= now.getTime() + SCAN_CUTOFF_MS;
  const angle = r.pick ?? r.prono ?? null;
  if (started) return { verdict: "EN_COURS", angle, reason: "Match commencé ou imminent : il n'est plus proposé avant le coup d'envoi.", stake: null, analysed: true };
  const reason =
    r.verdict === "ATTENDRE" ? `À attendre : ${r.attente || "une information manque"}.` : r.conclusion || r.titre || (r.verdict === "PASSER" ? "Pas de pari." : "");
  return { verdict: r.verdict, angle, reason, stake: r.verdict === "JOUER" ? r.stake : null, analysed: true };
}

const RANK: Record<ScanVerdict, number> = { JOUER: 0, A_VERIFIER: 1, ATTENDRE: 2, PASSER: 3, EN_COURS: 4, TERMINE: 5 };

/** Classement : par verdict, puis mise, puis confiance (chance du pari étudié), puis heure. */
export function rankScan<T extends ScanRowCore & { kickoff: string }>(rows: T[]): T[] {
  return rows.slice().sort(
    (a, b) =>
      RANK[a.verdict] - RANK[b.verdict] ||
      (b.stake ?? 0) - (a.stake ?? 0) ||
      (b.angle ? 1 : 0) - (a.angle ? 1 : 0) ||
      (b.angle?.p ?? 0) - (a.angle?.p ?? 0) ||
      a.kickoff.localeCompare(b.kickoff),
  );
}
