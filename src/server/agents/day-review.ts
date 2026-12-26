import { legPick, settleByScore } from "@/features/bankroll/combo";

/**
 * Bilan du jour : ce que le Lab a proposé, match par match, comparé au résultat réel, et ce que l'utilisateur a joué.
 * Calcul pur (aucun accès à la base) : la page et la notification le lisent.
 */

export type PickOutcome = "WON" | "LOST" | "UNVERIFIABLE" | "VOID" | "PENDING";

export interface ReviewPickIn {
  matchId: string;
  market: string;
  selection: string;
  odds: number;
  /** autre option de la table (pas le pronostic principal du match) */
  extra: boolean;
  /** aucune cote relevée : `odds` est la cote juste, pas un prix réel */
  unpriced: boolean;
  confiance: string | null;
  /** pronos du Lab : prono sûr, belle surprise ou joueur */
  kind?: string | null;
  /** résultat déjà réglé par le suivi « papier » */
  result: string | null;
  createdAt: Date;
}
export interface ReviewMatchIn {
  id: string;
  label: string;
  competition: string;
  kickoff: Date;
  status: string;
  homeScore: number | null;
  awayScore: number | null;
  htHome: number | null;
  htAway: number | null;
}
export interface PlayedLeg {
  matchId: string | null;
  market: string;
  selection: string;
}

export interface ReviewPick {
  label: string;
  market: string;
  selection: string;
  odds: number;
  extra: boolean;
  unpriced: boolean;
  confiance: string | null;
  outcome: PickOutcome;
  played: boolean;
  kind?: string | null;
}
export interface ReviewMatch {
  id: string;
  label: string;
  competition: string;
  kickoff: string;
  /** score final, ou null (pas encore joué, reporté, résultat indisponible) */
  score: string | null;
  state: "FINISHED" | "PENDING" | "CANCELLED" | "NO_RESULT";
  picks: ReviewPick[];
}
export interface ReviewTally {
  total: number;
  won: number;
  lost: number;
  /** réglées (gagnées + perdues) */
  settled: number;
  /** gain net à 1 € par proposition réglée avec un vrai prix (unités), ou null s'il n'y en a aucune */
  profit: number | null;
  /** propositions comptées dans le gain */
  priced: number;
}
export interface DayReview {
  day: string;
  /** tous les matchs sont terminés (ou reportés, ou sans résultat après le délai) */
  complete: boolean;
  matches: ReviewMatch[];
  lab: ReviewTally;
  main: ReviewTally;
  played: ReviewTally;
  notPlayed: ReviewTally;
  /** propositions gagnantes non jouées */
  missed: { label: string; match: string; odds: number }[];
  unverifiable: number;
  pending: number;
  /** pronos du Lab par type (prono sûr, belle surprise, joueur), vide pour les pronos des consultants */
  byKind: { kind: string; t: ReviewTally }[];
}

const KIND_ORDER = ["sûr", "surprise", "joueur"];

/** Après ce délai sans score final, le match ne bloque plus le bilan (données en retard ou match abandonné). */
export const NO_RESULT_AFTER_MS = 5 * 3600_000;

const key = (matchId: string | null, market: string, selection: string) => `${matchId}|${market}|${selection}`;

function stateOf(m: ReviewMatchIn, now: Date): ReviewMatch["state"] {
  if (m.status === "POSTPONED" || m.status === "CANCELLED") return "CANCELLED";
  if (m.status === "FINISHED" && m.homeScore !== null && m.awayScore !== null) return "FINISHED";
  if (now.getTime() - m.kickoff.getTime() > NO_RESULT_AFTER_MS) return "NO_RESULT";
  return "PENDING";
}

function outcomeOf(p: ReviewPickIn, m: ReviewMatchIn, state: ReviewMatch["state"]): PickOutcome {
  if (state === "CANCELLED") return "VOID";
  if (state !== "FINISHED") return state === "NO_RESULT" ? "UNVERIFIABLE" : "PENDING";
  if (p.result === "WON" || p.result === "LOST") return p.result;
  const ht = m.htHome !== null && m.htAway !== null ? { h: m.htHome, a: m.htAway } : null;
  const settled = settleByScore(p.market, p.selection, m.homeScore!, m.awayScore!, ht);
  if (settled) return settled;
  // « remboursé si nul » sur un match nul : mise rendue
  if (p.market === "Remboursé si nul" && m.homeScore === m.awayScore) return "VOID";
  return "UNVERIFIABLE";
}

export function tally(picks: ReviewPick[]): ReviewTally {
  const won = picks.filter((p) => p.outcome === "WON");
  const lost = picks.filter((p) => p.outcome === "LOST");
  const priced = [...won, ...lost].filter((p) => !p.unpriced);
  const profit = priced.length ? priced.reduce((a, p) => a + (p.outcome === "WON" ? p.odds - 1 : -1), 0) : null;
  return { total: picks.length, won: won.length, lost: lost.length, settled: won.length + lost.length, profit, priced: priced.length };
}

export function buildDayReview({
  day,
  matches,
  picks,
  played,
  now,
}: {
  day: string;
  matches: ReviewMatchIn[];
  picks: ReviewPickIn[];
  played: PlayedLeg[];
  now: Date;
}): DayReview {
  const playedKeys = new Set(played.map((l) => key(l.matchId, l.market, l.selection)));
  const byMatch = new Map(matches.map((m) => [m.id, m]));
  // une même proposition peut venir du billet et d'une analyse du match : la plus récente compte
  const latest = new Map<string, ReviewPickIn>();
  for (const p of picks.slice().sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    if (!byMatch.has(p.matchId)) continue;
    const k = key(p.matchId, p.market, p.selection);
    const prev = latest.get(k);
    // le pronostic principal garde son rang même si une analyse plus récente le propose en « autre option »
    latest.set(k, prev && !prev.extra && p.extra ? { ...p, extra: false } : p);
  }
  const rows: ReviewMatch[] = [];
  for (const m of matches) {
    const mine = [...latest.values()].filter((p) => p.matchId === m.id);
    if (!mine.length) continue;
    const state = stateOf(m, now);
    rows.push({
      id: m.id,
      label: m.label,
      competition: m.competition,
      kickoff: m.kickoff.toISOString(),
      score: state === "FINISHED" ? `${m.homeScore}-${m.awayScore}` : null,
      state,
      picks: mine
        .sort((a, b) => Number(a.extra) - Number(b.extra) || KIND_ORDER.indexOf(a.kind ?? "") - KIND_ORDER.indexOf(b.kind ?? ""))
        .map((p) => ({
          label: legPick(m.label, p.market, p.selection),
          market: p.market,
          selection: p.selection,
          odds: p.odds,
          extra: p.extra,
          unpriced: p.unpriced,
          confiance: p.confiance,
          outcome: outcomeOf(p, m, state),
          kind: p.kind ?? null,
          played: playedKeys.has(key(m.id, p.market, p.selection)),
        })),
    });
  }
  rows.sort((a, b) => a.kickoff.localeCompare(b.kickoff) || a.label.localeCompare(b.label));
  const all = rows.flatMap((r) => r.picks);
  const missed = rows.flatMap((r) => r.picks.filter((p) => p.outcome === "WON" && !p.played).map((p) => ({ label: p.label, match: r.label, odds: p.odds })));
  return {
    day,
    complete: rows.length > 0 && rows.every((r) => r.state !== "PENDING"),
    matches: rows,
    lab: tally(all),
    main: tally(all.filter((p) => !p.extra)),
    played: tally(all.filter((p) => p.played)),
    notPlayed: tally(all.filter((p) => !p.played)),
    missed,
    unverifiable: all.filter((p) => p.outcome === "UNVERIFIABLE").length,
    pending: all.filter((p) => p.outcome === "PENDING").length,
    byKind: KIND_ORDER.map((kind) => ({ kind, t: tally(all.filter((p) => p.kind === kind)) })).filter((x) => x.t.total > 0),
  };
}

/** Jour (heure de Paris) dont le bilan est montré : la veille jusqu'au billet de midi, puis le jour même. */
export function reviewOffset(parisMinutes: number, releaseMin: number) {
  return parisMinutes < releaseMin ? -1 : 0;
}
