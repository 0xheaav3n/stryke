import "server-only";
import { db } from "@/server/db";
import { AGENTS } from "@/server/agents/definitions";
import { ANALYST_MODE } from "@/server/agents/analyst";
import { readReport, type TableMatch } from "@/server/agents/analyst-report";
import { dailyInfo, parisDayBounds } from "@/server/agents/orchestrator";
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

/**
 * Pronostics du Lab réglés depuis le début de la saison, pour son bilan : ses pronos (prono sûr, belle surprise,
 * joueur) dès qu'ils existent ; avant eux, les pronostics du billet des consultants.
 */
export async function labSettledLegs(now = new Date()): Promise<LabLeg[]> {
  const rows = await db.suggestionLeg.findMany({
    where: { result: { in: ["WON", "LOST"] }, suggestion: { risk: { not: null }, createdAt: { gte: seasonStartOf(now) } } },
    select: { market: true, odds: true, result: true, suggestion: { select: { createdAt: true, support: true, risk: true } } },
  });
  const first = await db.suggestion.findFirst({ where: { risk: { startsWith: "LAB_" } }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
  return rows
    .filter((r) => (r.suggestion.risk ?? "").startsWith("LAB_") || !first || r.suggestion.createdAt < first.createdAt)
    .map((r) => ({ market: r.market, odds: r.odds, result: r.result as "WON" | "LOST", createdAt: r.suggestion.createdAt, unpriced: /"unpriced":true/.test(r.suggestion.support ?? "") }));
}
