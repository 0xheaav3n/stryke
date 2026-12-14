import "server-only";
import { followedCompetitionWhere, followedMatchWhere } from "@/server/services/scope";
import { db } from "@/server/db";
import { ACTIVE_PROVIDER_ID, getProvider } from "@/server/data-sources/registry";
import { APP_TIMEZONE } from "@/lib/config";
import type { Prisma } from "@/generated/prisma/client";
import { cacheLife, cacheTag } from "next/cache";
import { FOOTBALL_TAG } from "@/server/cache";

const matchInclude = { homeTeam: true, awayTeam: true, competition: true } satisfies Prisma.MatchInclude;
export type MatchListItem = Prisma.MatchGetPayload<{ include: typeof matchInclude }>;

/** Bornes UTC d'un jour "YYYY-MM-DD" à Paris (approximation ±1h suffisante grâce au filtrage final). */
function dayBounds(day: string) {
  const start = new Date(`${day}T00:00:00Z`);
  return { gte: new Date(start.getTime() - 3 * 3600_000), lt: new Date(start.getTime() + 27 * 3600_000) };
}
const parisDay = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/** Liste des matchs, lue en base sans cache : statut et score identiques à ceux du direct au même instant. */
export async function listMatches(filters: { q?: string; competition?: string; day?: string }) {
  // seules les données de la source active sont affichées (jamais de mélange démo / réel)
  const where: Prisma.MatchWhereInput = { source: ACTIVE_PROVIDER_ID, ...followedMatchWhere() };
  if (filters.competition) where.competitionId = filters.competition;
  if (filters.day) where.kickoff = dayBounds(filters.day);
  if (filters.q) {
    where.OR = [{ homeTeam: { name: { contains: filters.q } } }, { awayTeam: { name: { contains: filters.q } } }];
  }
  const rows = await db.match.findMany({ where, include: matchInclude, orderBy: { kickoff: "asc" } });
  return filters.day ? rows.filter((m) => parisDay(m.kickoff) === filters.day) : rows;
}

export async function listCompetitions() {
  "use cache";
  cacheTag(FOOTBALL_TAG);
  cacheLife({ stale: 60, revalidate: 3600, expire: 86400 });
  return db.competition.findMany({ where: { source: ACTIVE_PROVIDER_ID, ...followedCompetitionWhere() }, orderBy: { name: "asc" } });
}

export async function getMatch(id: string) {
  return db.match.findUnique({
    where: { id },
    include: {
      ...matchInclude,
      stats: { orderBy: { id: "asc" } },
      events: { orderBy: { minute: "asc" } },
      lineups: { orderBy: [{ side: "asc" }, { number: "asc" }] },
      odds: { orderBy: { id: "asc" } },
      debates: { select: { id: true, verdict: true, mode: true } },
    },
  });
}

export async function getTodayMatches(now: Date) {
  return listMatches({ day: parisDay(now) });
}

export async function getLiveMatches() {
  return db.match.findMany({ where: { status: "LIVE", source: ACTIVE_PROVIDER_ID, ...followedMatchWhere() }, include: matchInclude, orderBy: { kickoff: "asc" } });
}

export async function getDataFreshness() {
  "use cache";
  cacheTag(FOOTBALL_TAG);
  cacheLife({ stale: 30, revalidate: 300, expire: 3600 });
  const provider = getProvider();
  const lastSync = await db.syncLog.findFirst({ where: { source: provider.info.id }, orderBy: { startedAt: "desc" } });
  return { provider: provider.info, lastSync };
}

export { parisDay };

/**
 * Contexte d'avant-match tiré des données réelles en base (la source gratuite ne publie ni compositions,
 * ni évènements, ni statistiques) : classement des deux équipes, 5 derniers résultats, confrontations directes.
 */
export async function getMatchContext(match: { id: string; competitionId: string; homeTeamId: string; awayTeamId: string; kickoff: Date; source: string }) {
  "use cache";
  cacheTag(FOOTBALL_TAG);
  cacheLife({ stale: 60, revalidate: 600, expire: 3600 });
  const { competitionId, homeTeamId, awayTeamId, kickoff, source } = match;
  const results = (teamId: string) =>
    db.match.findMany({
      where: { source, status: "FINISHED", kickoff: { lt: kickoff }, OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] },
      include: { homeTeam: { select: { shortName: true, name: true } }, awayTeam: { select: { shortName: true, name: true } }, competition: { select: { name: true } } },
      orderBy: { kickoff: "desc" },
      take: 5,
    });
  const [standings, teamCount, homeForm, awayForm, h2h] = await Promise.all([
    db.standing.findMany({ where: { competitionId, teamId: { in: [homeTeamId, awayTeamId] } } }),
    db.standing.count({ where: { competitionId } }),
    results(homeTeamId),
    results(awayTeamId),
    db.match.findMany({
      where: {
        source,
        status: "FINISHED",
        OR: [
          { homeTeamId, awayTeamId },
          { homeTeamId: awayTeamId, awayTeamId: homeTeamId },
        ],
      },
      include: { homeTeam: { select: { shortName: true } }, awayTeam: { select: { shortName: true } }, competition: { select: { name: true } } },
      orderBy: { kickoff: "desc" },
      take: 5,
    }),
  ]);
  return {
    home: standings.find((s) => s.teamId === homeTeamId) ?? null,
    away: standings.find((s) => s.teamId === awayTeamId) ?? null,
    teamCount,
    homeForm,
    awayForm,
    h2h,
  };
}
