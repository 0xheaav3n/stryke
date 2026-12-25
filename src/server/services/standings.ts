import "server-only";
import { db } from "@/server/db";
import { formOf, sortCompetitions, type Played } from "@/features/standings/logic";
import { teamColors } from "./team-colors";
import { ACTIVE_PROVIDER_ID } from "@/server/data-sources/registry";
import { realConfig } from "@/server/data-sources/real/provider";
import { fdCompRef } from "@/server/data-sources/real/football-data";
import { saveEspnStandings } from "@/server/data-sources/real/steps";
import { espnLeagueName } from "@/server/data-sources/real/espn";

const TEAM_SELECT = { id: true, name: true, shortName: true, crestUrl: true } as const;

/** Compétitions qui ont un classement (championnats et coupes d'Europe), dans l'ordre d'affichage. */
export async function listTables() {
  const comps = await db.competition.findMany({
    where: { isDemo: false, id: { in: (await db.standing.groupBy({ by: ["competitionId"] })).map((g) => g.competitionId) } },
    select: { id: true, name: true, country: true },
  });
  return sortCompetitions(comps);
}

/** Classement d'une compétition, avec la forme (5 derniers matchs de la compétition) de chaque équipe. */
export async function getTable(competitionId: string) {
  const [rows, recent] = await Promise.all([
    db.standing.findMany({ where: { competitionId }, orderBy: { position: "asc" } }),
    db.match.findMany({
      where: { competitionId, status: "FINISHED", homeScore: { not: null }, awayScore: { not: null } },
      orderBy: { kickoff: "asc" },
      select: { homeTeamId: true, awayTeamId: true, homeScore: true, awayScore: true },
    }),
  ]);
  const games = new Map<string, Played[]>();
  for (const m of recent) {
    games.set(m.homeTeamId, [...(games.get(m.homeTeamId) ?? []), { home: true, gf: m.homeScore!, ga: m.awayScore! }]);
    games.set(m.awayTeamId, [...(games.get(m.awayTeamId) ?? []), { home: false, gf: m.awayScore!, ga: m.homeScore! }]);
  }
  const teams = new Map((await db.team.findMany({ where: { id: { in: rows.map((r) => r.teamId) } }, select: TEAM_SELECT })).map((t) => [t.id, t] as const));
  const fetchedAt = rows.reduce<Date | null>((a, r) => (!a || r.fetchedAt > a ? r.fetchedAt : a), null);
  return { rows: rows.flatMap((r) => { const team = teams.get(r.teamId); return team ? [{ ...r, team, form: formOf(games.get(r.teamId) ?? []) }] : []; }), fetchedAt };
}

/** Début de la saison en cours (1er juillet). */
export function seasonStart(now: Date) {
  const y = now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  return new Date(Date.UTC(y, 6, 1));
}

/** Fiche d'un club : classements, prochains matchs, derniers résultats, bilan de la saison et buteurs. */
export async function getTeamPage(teamId: string, now: Date) {
  const team = await db.team.findUnique({ where: { id: teamId }, select: { id: true, name: true, shortName: true, crestUrl: true, country: true, colors: true } });
  if (!team) return null;
  const since = seasonStart(now);
  const either = { OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] };
  const matchSelect = {
    id: true,
    kickoff: true,
    status: true,
    homeTeamId: true,
    homeScore: true,
    awayScore: true,
    competition: { select: { id: true, name: true } },
    homeTeam: { select: TEAM_SELECT },
    awayTeam: { select: TEAM_SELECT },
  } as const;
  const [standings, played, upcoming, scorers, colors] = await Promise.all([
    db.standing.findMany({ where: { teamId } }).then(async (list) => {
      const comps = new Map((await db.competition.findMany({ where: { id: { in: list.map((s) => s.competitionId) } }, select: { id: true, name: true } })).map((c) => [c.id, c] as const));
      return list.flatMap((s) => { const competition = comps.get(s.competitionId); return competition ? [{ ...s, competition }] : []; });
    }),
    db.match.findMany({
      where: { ...either, isDemo: false, status: "FINISHED", kickoff: { gte: since }, homeScore: { not: null }, awayScore: { not: null } },
      orderBy: { kickoff: "asc" },
      select: matchSelect,
    }),
    db.match.findMany({
      where: { ...either, isDemo: false, status: { in: ["SCHEDULED", "LIVE"] }, kickoff: { gte: new Date(now.getTime() - 3 * 3600_000) } },
      orderBy: { kickoff: "asc" },
      take: 3,
      select: matchSelect,
    }),
    db.playerMatchStat.groupBy({
      by: ["playerRef"],
      where: { teamId, match: { kickoff: { gte: since } } },
      _sum: { goals: true, assists: true },
      _count: { _all: true },
      orderBy: { _sum: { goals: "desc" } },
      take: 12,
    }),
    teamColors([{ id: team.id, crestUrl: team.crestUrl, colors: team.colors }]).catch(() => ({}) as Record<string, string[]>),
  ]);
  const names = scorers.length
    ? new Map((await db.playerMatchStat.findMany({ where: { teamId, playerRef: { in: scorers.map((s) => s.playerRef) } }, orderBy: { match: { kickoff: "desc" } }, select: { playerRef: true, name: true } })).map((p) => [p.playerRef, p.name] as const).reverse())
    : new Map<string, string>();
  const games = played.map((m) => {
    const home = m.homeTeamId === teamId;
    return { ...m, home, gf: (home ? m.homeScore : m.awayScore)!, ga: (home ? m.awayScore : m.homeScore)!, opponent: home ? m.awayTeam : m.homeTeam };
  });
  return {
    team,
    color: (colors as Record<string, string[]>)[team.id]?.[0] ?? "#c5f368",
    standings: sortStandings(standings),
    games,
    upcoming,
    scorers: scorers
      .filter((s) => (s._sum.goals ?? 0) + (s._sum.assists ?? 0) > 0)
      .map((s) => ({ playerRef: s.playerRef, name: names.get(s.playerRef) ?? "?", goals: s._sum.goals ?? 0, assists: s._sum.assists ?? 0, games: s._count._all }))
      .sort((a, b) => b.goals - a.goals || b.assists - a.assists)
      .slice(0, 6),
  };
}

function sortStandings<T extends { competition: { id: string; name: string } }>(list: T[]) {
  const order = sortCompetitions(list.map((s) => s.competition)).map((c) => c.id);
  return [...list].sort((a, b) => order.indexOf(a.competition.id) - order.indexOf(b.competition.id));
}

/**
 * Championnats suivis via ESPN dont le classement n'est pas encore en base (nouvelle ligue) : récupéré tout de suite,
 * à la première ouverture du Classement, sans attendre la mise à jour automatique. Rend le nombre de classements ajoutés.
 */
export async function fetchMissingTables(): Promise<number> {
  if (ACTIVE_PROVIDER_ID !== "real") return 0;
  // noms des ligues mis à jour sans attendre la prochaine lecture du calendrier
  let renamed = 0;
  const comps = await db.competition.findMany({ where: { source: "real", isDemo: false }, select: { id: true, sourceRef: true, name: true } });
  for (const c of comps) {
    const name = espnLeagueName(c.sourceRef.replace(/^fd-c-/, ""));
    if (name && name !== c.name) {
      await db.competition.update({ where: { id: c.id }, data: { name } });
      renamed++;
    }
  }
  const leagues = realConfig().espnLeagues.filter((l) => l.table);
  const have = new Set((await db.standing.groupBy({ by: ["competitionId"] })).map((g) => g.competitionId));
  const missing = leagues.filter((l) => !have.has(`real:${fdCompRef(l.code)}`));
  const done = await Promise.all(
    missing.map((l) =>
      saveEspnStandings(db, l.code)
        .then(() => true)
        .catch(() => false),
    ),
  );
  return done.filter(Boolean).length + renamed;
}
