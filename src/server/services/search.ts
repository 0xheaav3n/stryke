import "server-only";
import { db } from "@/server/db";
import { rankByName } from "@/features/search/fold";
import { searchPlayers } from "./players";

const TEAM = { id: true, name: true, shortName: true, crestUrl: true } as const;

/** Recherche globale : équipes, matchs de ces équipes (en cours, à venir, derniers), joueurs et ligues. */
export async function searchAll(q: string, now = new Date()) {
  const term = q.trim().slice(0, 60);
  if (term.length < 2) return null;
  const [teams, comps, players] = await Promise.all([
    db.team.findMany({ where: { homeGames: { some: { isDemo: false } } }, select: { ...TEAM, country: true } }),
    db.competition.findMany({ where: { isDemo: false }, select: { id: true, name: true, country: true } }),
    searchPlayers(term, now, 8).catch(() => []),
  ]);
  const foundTeams = rankByName(teams, term, (t) => [t.name, t.shortName], 8);
  const foundComps = rankByName(comps, term, (c) => [c.name, c.country ?? ""].filter(Boolean), 5);
  const ids = foundTeams.slice(0, 4).map((t) => t.id);
  const select = { id: true, kickoff: true, status: true, minute: true, homeScore: true, awayScore: true, competition: { select: { name: true } }, homeTeam: { select: TEAM }, awayTeam: { select: TEAM } } as const;
  const involve = { isDemo: false, OR: [{ homeTeamId: { in: ids } }, { awayTeamId: { in: ids } }] };
  const [next, last] = ids.length
    ? await Promise.all([
        db.match.findMany({ where: { ...involve, status: { in: ["LIVE", "SCHEDULED"] }, kickoff: { gte: new Date(now.getTime() - 3 * 3600_000) } }, orderBy: { kickoff: "asc" }, take: 5, select }),
        db.match.findMany({ where: { ...involve, status: "FINISHED" }, orderBy: { kickoff: "desc" }, take: 3, select }),
      ])
    : [[], []];
  return { teams: foundTeams, competitions: foundComps, players, matches: [...next, ...last] };
}
export type SearchResults = NonNullable<Awaited<ReturnType<typeof searchAll>>>;
