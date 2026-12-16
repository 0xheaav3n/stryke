import "server-only";
import { db } from "@/server/db";
import { loadTable, parisDayBounds } from "@/server/agents/orchestrator";
import { reportBet } from "@/server/agents/analyst-dossier";
import { analysedScanRow, computeScanRow, rankScan, type ScanRowCore } from "@/server/agents/day-scan";
import type { ReportMatchV2 } from "@/server/agents/analyst-report";
import { followedMatchWhere } from "./scope";

export interface DayScanRow extends ScanRowCore {
  matchId: string;
  competition: string;
  kickoff: string;
  status: string;
  score: { home: number; away: number } | null;
  home: { name: string; shortName: string; crest: string | null };
  away: { name: string; shortName: string; crest: string | null };
  /** l'analyse de l'analyste, quand il a étudié ce match aujourd'hui */
  report: ReportMatchV2 | null;
}

/**
 * Tous les matchs du jour des compétitions suivies (demain si tout est joué), chacun avec son verdict.
 * `reports` : les matchs étudiés par l'analyste aujourd'hui (le plus récent d'abord) ; leur verdict prime.
 */
export async function getDayScan(reports: ReportMatchV2[], now = new Date()): Promise<{ day: "today" | "tomorrow"; rows: DayScanRow[] }> {
  const load = async (offset: number) => {
    const { start, end } = parisDayBounds(now, offset);
    return db.match.findMany({
      where: { ...followedMatchWhere(), isDemo: false, kickoff: { gte: start, lt: end } },
      include: { homeTeam: true, awayTeam: true, competition: { select: { name: true } } },
      orderBy: { kickoff: "asc" },
      take: 80,
    });
  };
  let day: "today" | "tomorrow" = "today";
  let matches = await load(0);
  if (!matches.some((m) => m.status === "SCHEDULED" && m.kickoff > now)) {
    const next = await load(1);
    if (next.length) {
      matches = next;
      day = "tomorrow";
    }
  }

  const reportOf = new Map<string, ReportMatchV2>();
  for (const r of reports) if (!reportOf.has(r.matchId)) reportOf.set(r.matchId, r);

  // cotes et probabilités des matchs à venir que l'analyste n'a pas étudiés (même moteur que l'analyse)
  const open = matches.filter((m) => m.status === "SCHEDULED" && !reportOf.has(m.id));
  const { candidates } = open.length ? await loadTable(open.map((m, i) => ({ ref: `M${i + 1}`, matchId: m.id })), now) : { candidates: [] };
  const quotes = open.length
    ? await db.oddsQuote.findMany({ where: { matchId: { in: open.map((m) => m.id) } }, select: { matchId: true, market: true, selection: true, fetchedAt: true } })
    : [];
  const toBet = (c: (typeof candidates)[number]) =>
    reportBet(c, quotes.find((q) => q.matchId === c.matchId && q.market === c.market && q.selection === c.selection)?.fetchedAt ?? null);

  const rows: DayScanRow[] = matches.map((m) => {
    const report = reportOf.get(m.id) ?? null;
    const core =
      report && m.status === "SCHEDULED" ? analysedScanRow(report, now) : computeScanRow(m, candidates.filter((c) => c.matchId === m.id), now, toBet);
    return {
      ...core,
      matchId: m.id,
      competition: m.competition.name,
      kickoff: m.kickoff.toISOString(),
      status: m.status,
      score: m.homeScore !== null && m.awayScore !== null && m.status !== "SCHEDULED" ? { home: m.homeScore, away: m.awayScore } : null,
      home: { name: m.homeTeam.name, shortName: m.homeTeam.shortName, crest: m.homeTeam.crestUrl },
      away: { name: m.awayTeam.name, shortName: m.awayTeam.shortName, crest: m.awayTeam.crestUrl },
      report,
    };
  });
  return { day, rows: rankScan(rows) };
}
