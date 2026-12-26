import "server-only";
import { db } from "@/server/db";
import { AGENTS } from "@/server/agents/definitions";
import { ANALYST_MODE } from "@/server/agents/analyst";
import { readReport, type TableMatch } from "@/server/agents/analyst-report";
import { dailyInfo, loadTable, parisDayBounds } from "@/server/agents/orchestrator";
import { pickProno, playRefusal, pronoRefusal } from "@/server/agents/analyst-core";
import { devig, modelProbability } from "@/server/agents/quant-engine";
import { calibrate } from "@/server/agents/calibration";
import { legPick } from "@/features/bankroll/combo";
import { rankBets, type Outcome, type VerdictBet } from "@/features/matches/match-verdict";
import { activeEngineStatus } from "@/server/agents/engines";
import { cacheLife, cacheTag } from "next/cache";
import { LAB_TAG } from "@/server/cache";
import { getMatchInsights } from "./match-insights";
import { playerBets, type PlayerBet } from "@/features/matches/player-bets";
import { seasonStartOf, type LabLeg } from "@/features/bankroll/lab-bilan";

/**
 * L'avis du Lab, là où on en a besoin (accueil, fiche d'un match) : le Lab tourne en arrière-plan, sans onglet à lui.
 * Lecture seule du billet du jour (rapport v3 de la table) et des analyses d'un match.
 */

export type BilletState = "held" | "ready" | "running" | "failed" | "preparing";

export interface LabToday {
  state: BilletState;
  debateId: string | null;
  matches: TableMatch[];
  error: string | null;
  /** moteur prêt et aucune analyse en cours : le billet peut se lancer tout seul */
  canAutoLaunch: boolean;
}

const reportOfMessages = (messages: { content: string }[]) => messages.map((m) => readReport(m.content)).find(Boolean) ?? null;

/** Le billet du jour : caché avant midi, prêt, en préparation ou en échec. */
export async function getLabToday(now = new Date()): Promise<LabToday> {
  const [{ debateId, held }, engine, running] = await Promise.all([
    dailyInfo(now),
    activeEngineStatus().catch(() => ({ ready: false })),
    db.debate.findFirst({ where: { status: "RUNNING", mode: { not: "DEMO_STATIC" } }, select: { id: true } }),
  ]);
  const daily = debateId
    ? await db.debate.findUnique({ where: { id: debateId }, select: { id: true, status: true, error: true, mode: true, messages: { select: { content: true }, orderBy: { createdAt: "asc" } } } })
    : null;
  const report = daily?.status === "CLOSED" && daily.mode === ANALYST_MODE ? reportOfMessages(daily.messages) : null;
  const v3 = report?.v === 3 ? report : null;
  const base = { debateId: daily?.id ?? null, canAutoLaunch: !!engine.ready && !running };
  if (held) return { ...base, state: "held", matches: [], error: null };
  if (v3) return { ...base, state: "ready", matches: v3.matches, error: null };
  if (running && running.id === debateId) return { ...base, state: "running", matches: [], error: null };
  if (daily && (daily.status === "ERROR" || daily.status === "CANCELLED")) return { ...base, state: "failed", matches: [], error: daily.error };
  return { ...base, state: "preparing", matches: [], error: null };
}

/**
 * L'avis de la table pour un match : la plus récente analyse terminée (billet du jour ou analyse du match) qui le
 * contient. Le billet du jour reste caché jusqu'à midi.
 */
export async function labForMatch(matchId: string, now = new Date()): Promise<{ debateId: string; match: TableMatch } | null> {
  const [{ debateId: dailyId, held }, debates] = await Promise.all([
    dailyInfo(now),
    db.debate.findMany({
      where: { mode: ANALYST_MODE, status: "CLOSED", matchLinks: { some: { matchId } }, createdAt: { gte: parisDayBounds(now, -6).start } },
      orderBy: { createdAt: "desc" },
      take: 4,
      select: { id: true, messages: { select: { content: true }, orderBy: { createdAt: "asc" } } },
    }),
  ]);
  for (const d of debates) {
    if (held && d.id === dailyId) continue;
    const r = reportOfMessages(d.messages);
    const m = r?.v === 3 ? r.matches.find((x) => x.matchId === matchId) : undefined;
    if (m) return { debateId: d.id, match: m };
  }
  return null;
}

/** Noms et couleurs des consultants, dans l'ordre de parole. */
export const CONSULTANTS: Record<string, { name: string; accent: string }> = Object.fromEntries(AGENTS.map((a) => [a.id, { name: a.name, accent: a.accent }]));

/** Paris joueurs du Lab pour un match à venir (modèle joueurs et cotes « Buteur »), gardés une heure. */
export async function labPlayerBets(matchId: string): Promise<PlayerBet[]> {
  "use cache";
  cacheLife("hours");
  cacheTag(LAB_TAG);
  const m = await db.match.findUnique({
    where: { id: matchId },
    select: {
      id: true,
      competitionId: true,
      homeTeamId: true,
      awayTeamId: true,
      kickoff: true,
      status: true,
      homeTeam: { select: { id: true, name: true, crestUrl: true, colors: true } },
      awayTeam: { select: { id: true, name: true, crestUrl: true, colors: true } },
      odds: { select: { market: true, selection: true, price: true, avgPrice: true } },
    },
  });
  if (!m || m.status !== "SCHEDULED") return [];
  const ins = await getMatchInsights(m).catch(() => null);
  return ins ? playerBets(ins.players) : [];
}

/** Pronostics de la table du jour (billet dévoilé + analyses d'un match), pour les conseils sur Mes paris. */
export async function labTodayMatches(now = new Date()): Promise<TableMatch[]> {
  const [{ debateId: dailyId, held }, debates] = await Promise.all([
    dailyInfo(now),
    db.debate.findMany({
      where: { mode: ANALYST_MODE, status: "CLOSED", createdAt: { gte: parisDayBounds(now, 0).start } },
      orderBy: { createdAt: "desc" },
      take: 12,
      select: { id: true, messages: { select: { content: true }, orderBy: { createdAt: "asc" } } },
    }),
  ]);
  const seen = new Set<string>();
  const out: TableMatch[] = [];
  for (const d of debates) {
    if (held && d.id === dailyId) continue;
    const r = reportOfMessages(d.messages);
    if (r?.v !== 3) continue;
    for (const m of r.matches)
      if (!seen.has(m.matchId)) {
        seen.add(m.matchId);
        out.push(m);
      }
  }
  return out;
}

/** Pronostics principaux du Lab réglés depuis le début de la saison, pour son bilan. */
export async function labSettledLegs(now = new Date()): Promise<LabLeg[]> {
  const rows = await db.suggestionLeg.findMany({
    where: { result: { in: ["WON", "LOST"] }, suggestion: { risk: { not: null }, createdAt: { gte: seasonStartOf(now) } } },
    select: { market: true, odds: true, result: true, suggestion: { select: { createdAt: true, support: true } } },
  });
  return rows.map((r) => ({ market: r.market, odds: r.odds, result: r.result as "WON" | "LOST", createdAt: r.suggestion.createdAt, unpriced: /"unpriced":true/.test(r.suggestion.support ?? "") }));
}

export interface LabEngine {
  /** paris retenus (de valeur, plus le prono s'il est défendable), du plus sûr au plus risqué ; vide = pas de pari */
  bets: VerdictBet[];
  noBet: boolean;
  /** 1N2 du modèle (corrigé par le calibrage) et des bookmakers (marge retirée) */
  lab: Outcome | null;
  market: Outcome | null;
  winOdds: { home: number | null; away: number | null };
}

/**
 * Avis du Lab sans attendre le billet : le même moteur que la table (cotes, modèle de buts calibré, règles de valeur et
 * de prono), sans les consultants. Gardé une heure par match (`hour` : AAAA-MM-JJTHH en UTC).
 */
export async function labEngineFor(matchId: string, hour: string): Promise<LabEngine | null> {
  "use cache";
  cacheLife("hours");
  cacheTag(LAB_TAG);
  const now = new Date(`${hour}:00:00.000Z`);
  const { candidates, matchesIn, curves } = await loadTable([{ ref: "M1", matchId }], now);
  const m = matchesIn[0];
  if (!m) return null;
  const mine = candidates.filter((c) => c.matchId === matchId && c.market !== "Buteur");
  const value = mine.filter((c) => !playRefusal(c)).sort((a, b) => b.ev - a.ev);
  const prono = pickProno(mine);
  const chosen = [...value];
  if (prono && !pronoRefusal(prono) && !chosen.includes(prono)) chosen.push(prono);
  const bets = value.length ? rankBets(chosen.map((c) => ({ label: legPick(m.label, c.market, c.selection), market: c.market, selection: c.selection, p: c.pFinal, odds: c.odds, ev: c.ev }))) : [];
  const q = (sel: string) => m.odds.find((o) => o.market === "1X2" && o.selection === sel);
  const q1 = q("1"), qx = q("X"), q2 = q("2");
  const mk = q1 && qx && q2 ? devig([q1.avgPrice ?? q1.price, qx.avgPrice ?? qx.price, q2.avgPrice ?? q2.price]).probs : null;
  let lab: Outcome | null = null;
  if (m.model) {
    const raw = ["1", "X", "2"].map((s) => modelProbability(m.model!, "1X2", s) ?? 0);
    const fixed = raw.map((p) => (curves ? calibrate(p, curves.model) : p));
    const sum = fixed.reduce((a, b) => a + b, 0) || 1;
    lab = { home: fixed[0]! / sum, draw: fixed[1]! / sum, away: fixed[2]! / sum };
  }
  return {
    bets,
    noBet: value.length === 0,
    lab,
    market: mk ? { home: mk[0]!, draw: mk[1]!, away: mk[2]! } : null,
    winOdds: { home: q1?.price ?? null, away: q2?.price ?? null },
  };
}
