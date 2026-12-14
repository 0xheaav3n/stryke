import "server-only";
import { cache } from "react";
import { db } from "@/server/db";
import { ACTIVE_PROVIDER_ID } from "@/server/data-sources/registry";
import { fetchHead2Head, realConfig, type H2hRow } from "@/server/data-sources/real/provider";
import { buildKeyFacts, type FactResult } from "./key-facts";

const H2H_OK_MS = 7 * 86400_000;
const H2H_ERR_MS = 86400_000;

/**
 * Confrontations directes : d'abord celles déjà en base ; sinon football-data.org (toutes saisons),
 * gardées 7 jours en base (1 jour en cas d'échec, pour ne pas réessayer à chaque visite).
 */
export const headToHead = cache(async (matchId: string): Promise<FactResult[]> => {
  const m = await db.match.findUnique({ where: { id: matchId }, select: { id: true, sourceRef: true, source: true, homeTeamId: true, awayTeamId: true, kickoff: true } });
  if (!m) return [];
  const local = await db.match.findMany({
    where: {
      source: m.source,
      status: "FINISHED",
      kickoff: { lt: m.kickoff },
      OR: [
        { homeTeamId: m.homeTeamId, awayTeamId: m.awayTeamId },
        { homeTeamId: m.awayTeamId, awayTeamId: m.homeTeamId },
      ],
    },
    include: { homeTeam: { select: { name: true } }, awayTeam: { select: { name: true } }, competition: { select: { name: true } } },
    orderBy: { kickoff: "desc" },
    take: 10,
  });
  const fromDb = local.map((r) => ({ kickoff: r.kickoff, homeTeamId: r.homeTeamId, awayTeamId: r.awayTeamId, homeScore: r.homeScore, awayScore: r.awayScore, homeName: r.homeTeam.name, awayName: r.awayTeam.name, competition: r.competition.name }));

  const fdId = Number(m.sourceRef.replace(/^fd-/, ""));
  const cfg = realConfig();
  if (ACTIVE_PROVIDER_ID !== "real" || !/^fd-\d+$/.test(m.sourceRef) || !cfg.fdToken) return fromDb;
  const key = `h2h:${m.id}`;
  const row = await db.appState.findUnique({ where: { key } });
  let cached: { at: string; rows: H2hRow[]; error?: string } | null = null;
  try {
    cached = row ? JSON.parse(row.value) : null;
  } catch {
    cached = null;
  }
  const fresh = cached && Date.now() - new Date(cached.at).getTime() < (cached.error ? H2H_ERR_MS : H2H_OK_MS);
  if (!fresh) {
    try {
      cached = { at: new Date().toISOString(), rows: await fetchHead2Head(cfg, fdId) };
    } catch (e) {
      cached = { at: new Date().toISOString(), rows: cached?.rows ?? [], error: e instanceof Error ? e.message : String(e) };
    }
    const value = JSON.stringify(cached);
    await db.appState.upsert({ where: { key }, create: { key, value }, update: { value } }).catch(() => {});
  }
  const remote = (cached?.rows ?? [])
    .map((r) => ({ kickoff: new Date(r.kickoff), homeTeamId: `real:${r.homeRef}`, awayTeamId: `real:${r.awayRef}`, homeScore: r.homeScore, awayScore: r.awayScore, homeName: r.homeName, awayName: r.awayName, competition: r.competition ?? undefined }))
    .filter((r) => r.kickoff < m.kickoff);
  // fusion sans doublon (même jour), du plus récent au plus ancien
  const seen = new Set(fromDb.map((r) => r.kickoff.toISOString().slice(0, 10)));
  return [...fromDb, ...remote.filter((r) => !seen.has(r.kickoff.toISOString().slice(0, 10)))].sort((a, b) => b.kickoff.getTime() - a.kickoff.getTime()).slice(0, 10);
});

/** Buteurs de la saison d'une équipe (listes football-data.org en base). */
async function scorersOf(teamRef: string) {
  const lists = await db.appState.findMany({ where: { key: { startsWith: "scorers:" } } });
  const best = new Map<string, { name: string; goals: number; penalties: number }>();
  for (const l of lists) {
    try {
      for (const r of (JSON.parse(l.value) as { rows?: { name: string; teamRef: string; goals: number; penalties: number }[] }).rows ?? [])
        if (r.teamRef === teamRef && (best.get(r.name)?.goals ?? -1) < r.goals) best.set(r.name, { name: r.name, goals: r.goals, penalties: r.penalties });
    } catch {
      // liste illisible : ignorée
    }
  }
  return [...best.values()];
}

export async function getMatchKeyFacts(matchId: string, now = new Date()) {
  const m = await db.match.findUnique({
    where: { id: matchId },
    include: { homeTeam: true, awayTeam: true, odds: { where: { market: "1X2" } } },
  });
  if (!m) return [];
  const results = (teamId: string) =>
    db.match.findMany({
      where: { source: m.source, status: "FINISHED", kickoff: { lt: m.kickoff }, OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] },
      include: { competition: { select: { name: true } } },
      orderBy: { kickoff: "desc" },
      take: 5,
    });
  const [table, homeForm, awayForm, season, homeScorers, awayScorers, h2h] = await Promise.all([
    db.standing.findMany({ where: { competitionId: m.competitionId } }),
    results(m.homeTeamId),
    results(m.awayTeamId),
    db.match.findMany({
      where: { competitionId: m.competitionId, status: "FINISHED", kickoff: { lt: m.kickoff, gte: new Date(m.kickoff.getTime() - 330 * 86400_000) }, OR: [{ homeTeamId: m.homeTeamId }, { awayTeamId: m.awayTeamId }] },
    }),
    scorersOf(m.homeTeam.sourceRef),
    scorersOf(m.awayTeam.sourceRef),
    headToHead(m.id),
  ]);
  const price = (sel: string) => {
    const q = m.odds.find((o) => o.selection === sel);
    return q ? (q.avgPrice ?? q.price) : null;
  };
  const [p1, px, p2] = [price("1"), price("X"), price("2")];
  const res = (r: (typeof homeForm)[number]): FactResult => ({ kickoff: r.kickoff, homeTeamId: r.homeTeamId, awayTeamId: r.awayTeamId, homeScore: r.homeScore, awayScore: r.awayScore, competition: r.competition.name });
  return buildKeyFacts({
    now,
    kickoff: m.kickoff,
    home: { id: m.homeTeamId, name: m.homeTeam.name },
    away: { id: m.awayTeamId, name: m.awayTeam.name },
    table,
    homeForm: homeForm.map(res),
    awayForm: awayForm.map(res),
    season,
    homeScorers,
    awayScorers,
    odds1x2: p1 && px && p2 ? { home: p1, draw: px, away: p2 } : null,
    h2h,
  });
}
