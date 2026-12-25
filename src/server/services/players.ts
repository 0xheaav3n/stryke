import "server-only";
import { db } from "@/server/db";
import { mainPosition, propRates, rankTotals, totals, type StatKey, type StatLine } from "@/features/players/logic";
import { playerProps, fairOdds } from "@/features/matches/player-props";
import { seasonStart } from "./standings";

const LINE = { starter: true, goals: true, assists: true, shots: true, shotsOnTarget: true, foulsCommitted: true, foulsSuffered: true, yellow: true, red: true } as const;
const TEAM = { id: true, name: true, shortName: true, crestUrl: true } as const;

/** Classement des joueurs d'une compétition sur une statistique (saison en cours), et couverture des fiches. */
export async function playerRanking(competitionId: string, stat: StatKey, now: Date, limit = 50) {
  const since = seasonStart(now);
  const where = { match: { competitionId, isDemo: false, kickoff: { gte: since } } };
  // totaux additionnés par la base : une ligne par joueur, quel que soit le nombre de matchs
  const [sums, finished, detailed] = await Promise.all([
    db.playerMatchStat.groupBy({
      by: ["playerRef"],
      where,
      _sum: { goals: true, assists: true, shots: true, shotsOnTarget: true, foulsCommitted: true, foulsSuffered: true, yellow: true, red: true },
      _count: { _all: true },
    }),
    db.match.count({ where: { competitionId, isDemo: false, status: "FINISHED", kickoff: { gte: since } } }),
    db.match.count({ where: { competitionId, isDemo: false, status: "FINISHED", kickoff: { gte: since }, detailsAt: { not: null } } }),
  ]);
  const ranked = rankTotals(
    sums.map((g) => ({
      playerRef: g.playerRef,
      played: g._count._all,
      totals: {
        starter: false,
        goals: g._sum.goals ?? 0,
        assists: g._sum.assists ?? 0,
        shots: g._sum.shots ?? 0,
        shotsOnTarget: g._sum.shotsOnTarget ?? 0,
        foulsCommitted: g._sum.foulsCommitted ?? 0,
        foulsSuffered: g._sum.foulsSuffered ?? 0,
        yellow: g._sum.yellow ?? 0,
        red: g._sum.red ?? 0,
      },
    })),
    stat,
  ).slice(0, limit);
  // nom, club et poste : seulement pour les joueurs affichés
  const info = ranked.length
    ? await db.playerMatchStat.findMany({
        where: { ...where, playerRef: { in: ranked.map((r) => r.playerRef) } },
        orderBy: { match: { kickoff: "desc" } },
        select: { playerRef: true, name: true, teamId: true, position: true },
      })
    : [];
  const by = new Map<string, { name: string; teamId: string; pos: (string | null)[] }>();
  for (const i of info) {
    const p = by.get(i.playerRef) ?? { name: i.name, teamId: i.teamId, pos: [] };
    p.pos.push(i.position);
    by.set(i.playerRef, p);
  }
  const teams = new Map((await db.team.findMany({ where: { id: { in: [...new Set([...by.values()].map((p) => p.teamId))] } }, select: TEAM })).map((t) => [t.id, t]));
  return {
    rows: ranked.flatMap((r) => {
      const p = by.get(r.playerRef);
      return p ? [{ ...r, name: p.name, position: mainPosition(p.pos), team: teams.get(p.teamId) ?? null }] : [];
    }),
    coverage: { finished, detailed },
  };
}

/** Recherche d'un joueur par son nom (toutes compétitions, saison en cours). */
export async function searchPlayers(q: string, now: Date, limit = 30) {
  const term = q.trim();
  if (term.length < 2) return [];
  // recherche sans accents ni majuscules (« mbappe » trouve « Mbappé ») : noms de la saison, filtrés ici
  const since = seasonStart(now);
  const fold = (v: string) => v.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const want = fold(term);
  const names = await db.playerMatchStat.groupBy({ by: ["playerRef", "name"], where: { match: { isDemo: false, kickoff: { gte: since } } } });
  const refs = [...new Set(names.filter((n) => fold(n.name).includes(want)).map((n) => n.playerRef))].slice(0, 200);
  if (!refs.length) return [];
  const rows = await db.playerMatchStat.findMany({
    where: { playerRef: { in: refs }, match: { isDemo: false, kickoff: { gte: since } } },
    select: { playerRef: true, name: true, teamId: true, goals: true, assists: true, match: { select: { kickoff: true } } },
    orderBy: { match: { kickoff: "desc" } },
  });
  const by = new Map<string, { name: string; teamId: string; played: number; goals: number; assists: number }>();
  for (const r of rows) {
    const p = by.get(r.playerRef) ?? { name: r.name, teamId: r.teamId, played: 0, goals: 0, assists: 0 };
    p.played++;
    p.goals += r.goals;
    p.assists += r.assists;
    by.set(r.playerRef, p);
  }
  const list = [...by.entries()].sort((a, b) => b[1].played - a[1].played).slice(0, limit);
  const teams = new Map((await db.team.findMany({ where: { id: { in: [...new Set(list.map(([, p]) => p.teamId))] } }, select: TEAM })).map((t) => [t.id, t]));
  return list.map(([playerRef, p]) => ({ playerRef, ...p, team: teams.get(p.teamId) ?? null }));
}

/**
 * Fiche d'un joueur : bilan de la saison (toutes compétitions et par compétition), derniers matchs, réussite des
 * paris joueurs, et chances du Lab pour le prochain match de son équipe (modèle joueurs, contexte moyen).
 */
export async function getPlayerPage(playerRef: string, now: Date) {
  const since = seasonStart(now);
  const rows = await db.playerMatchStat.findMany({
    where: { playerRef, match: { isDemo: false, kickoff: { gte: since } } },
    orderBy: { match: { kickoff: "asc" } },
    select: {
      ...LINE,
      name: true,
      position: true,
      number: true,
      teamId: true,
      side: true,
      match: {
        select: { id: true, kickoff: true, homeScore: true, awayScore: true, competition: { select: { id: true, name: true } }, homeTeam: { select: TEAM }, awayTeam: { select: TEAM } },
      },
    },
  });
  if (!rows.length) return null;
  const last = rows.at(-1)!;
  const team = await db.team.findUnique({ where: { id: last.teamId }, select: { ...TEAM, colors: true } });

  const comps = new Map<string, { id: string; name: string; lines: StatLine[] }>();
  for (const r of rows) {
    const c = comps.get(r.match.competition.id) ?? { ...r.match.competition, lines: [] };
    c.lines.push(r);
    comps.set(c.id, c);
  }

  // prochain match de son équipe et chances du modèle joueurs sur ses 10 derniers matchs détaillés
  const [next, recent] = await Promise.all([
    db.match.findFirst({
      where: { isDemo: false, status: "SCHEDULED", kickoff: { gte: now }, OR: [{ homeTeamId: last.teamId }, { awayTeamId: last.teamId }] },
      orderBy: { kickoff: "asc" },
      select: { id: true, kickoff: true, homeTeamId: true, competition: { select: { name: true } }, homeTeam: { select: TEAM }, awayTeam: { select: TEAM } },
    }),
    db.match.findMany({
      where: { isDemo: false, status: "FINISHED", detailsAt: { not: null }, OR: [{ homeTeamId: last.teamId }, { awayTeamId: last.teamId }] },
      orderBy: { kickoff: "desc" },
      take: 10,
      select: { id: true, homeTeamId: true, homeScore: true, awayScore: true },
    }),
  ]);
  let chances: { score: number; assist: number; shotOnTarget: number; appear: number; odds: { score: number | null; assist: number | null; shotOnTarget: number | null } } | null = null;
  if (next && recent.length >= 3) {
    const games = [...recent].reverse();
    const lines = new Map(rows.map((r) => [r.match.id, r]));
    const teamGoals = games.map((g) => (g.homeTeamId === last.teamId ? g.homeScore : g.awayScore) ?? 0);
    const avg = teamGoals.reduce((a, b) => a + b, 0) / games.length;
    const p = playerProps(
      games.map((g, i) => {
        const l = lines.get(g.id);
        return { teamGoals: teamGoals[i]!, line: l ? { starter: l.starter, goals: l.goals, assists: l.assists, shotsOnTarget: l.shotsOnTarget } : null };
      }),
      mainPosition(rows.map((r) => r.position)),
      avg,
      avg,
    );
    if (p) chances = { score: p.score, assist: p.assist, shotOnTarget: p.shotOnTarget, appear: p.appear, odds: { score: fairOdds(p.score), assist: fairOdds(p.assist), shotOnTarget: fairOdds(p.shotOnTarget) } };
  }

  return {
    playerRef,
    name: last.name,
    number: last.number,
    position: mainPosition(rows.map((r) => r.position)),
    team,
    season: totals(rows),
    byCompetition: [...comps.values()].map((c) => ({ id: c.id, name: c.name, ...totals(c.lines) })),
    props: propRates(rows),
    games: rows
      .slice(-10)
      .reverse()
      .map((r) => {
        const home = r.side === "HOME";
        return { ...r, home, opponent: home ? r.match.awayTeam : r.match.homeTeam, gf: home ? r.match.homeScore : r.match.awayScore, ga: home ? r.match.awayScore : r.match.homeScore };
      }),
    next,
    chances,
  };
}
