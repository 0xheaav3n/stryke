import "server-only";
import { db } from "@/server/db";
import { clubEloRows } from "./elo-source";
import { eloCountry, findElo } from "./elo";
import { buildCrossReport, classifyCompetition, matchContext, type CrossReport, type TeamInput } from "./cross-league";
import { leagueBase, teamRates, type PastMatch } from "./quant-engine";

type Team = { id: string; name: string; shortName: string; aliases: string | null; country: string | null };

/**
 * Rapport Cross-League d'un match : contexte de la compétition, CLSI des deux clubs (ClubElo + force de leur
 * championnat + performances dans leur propre championnat), compositions passées. Aucune erreur ne remonte :
 * les données manquantes réduisent la confiance.
 */
export async function crossLeagueFor(
  m: { id: string; kickoff: Date; round: string | null; competitionId: string; competition: { sourceRef: string; name: string; country: string | null }; homeTeam: Team; awayTeam: Team },
  past: (PastMatch & { competitionId: string })[],
  now: Date,
): Promise<CrossReport> {
  const comp = classifyCompetition(m.competition.sourceRef, m.competition.name);
  const [rows, legs, comps, absences] = await Promise.all([
    clubEloRows(now).catch(() => []),
    db.match.findMany({
      where: { competitionId: m.competitionId, homeTeamId: m.awayTeam.id, awayTeamId: m.homeTeam.id, kickoff: { lt: m.kickoff, gte: new Date(m.kickoff.getTime() - 45 * 86400_000) } },
      select: { kickoff: true, homeScore: true, awayScore: true, status: true },
    }),
    db.competition.findMany({ select: { id: true, sourceRef: true, name: true } }),
    db.newsMatch.count({ where: { matchId: m.id, article: { categoryId: { in: ["INJURY", "SUSPENSION", "OFFICIAL_LINEUP", "PROBABLE_LINEUP"] } } } }).catch(() => 0),
  ]);
  const ctx = matchContext(
    comp,
    m.round,
    legs.map((l) => ({ homeIsOurAway: true, homeScore: l.status === "FINISHED" ? l.homeScore : null, awayScore: l.status === "FINISHED" ? l.awayScore : null, daysBefore: (m.kickoff.getTime() - l.kickoff.getTime()) / 86400_000 })),
  );
  const compInfo = new Map(comps.map((c) => [c.id, classifyCompetition(c.sourceRef, c.name)]));

  const input = async (t: Team): Promise<TeamInput> => {
    const elo = findElo([t.name, t.shortName, ...(t.aliases?.split("|") ?? [])], rows, eloCountry(m.competition.country) ?? eloCountry(t.country));
    // championnat national : celui de ClubElo, sinon celui où le club a le plus joué cette année
    const own = past.filter((p) => p.homeId === t.id || p.awayId === t.id);
    const counts = new Map<string, number>();
    for (const p of own) if (compInfo.get(p.competitionId)?.type === "LEAGUE") counts.set(p.competitionId, (counts.get(p.competitionId) ?? 0) + 1);
    const leagueId = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const li = leagueId ? compInfo.get(leagueId)! : null;
    const league = elo ? { country: elo.country, level: elo.level } : li?.country && li.level ? { country: li.country, level: li.level } : null;
    // forces mesurées dans son propre championnat (rapportées à la moyenne de cette ligue)
    const inLeague = leagueId ? past.filter((p) => p.competitionId === leagueId) : [];
    const rates = inLeague.length ? teamRates(t.id, inLeague, leagueBase(inLeague), now) : null;
    return { name: t.name, elo, league, rates };
  };
  const [home, away] = await Promise.all([input(m.homeTeam), input(m.awayTeam)]);

  const lineups = async (teamId: string) => {
    const games = await db.match.findMany({
      where: { status: "FINISHED", kickoff: { lt: m.kickoff }, OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }], lineups: { some: {} } },
      orderBy: { kickoff: "desc" },
      take: 6,
      select: { homeTeamId: true, lineups: { where: { starter: true }, select: { side: true, name: true } } },
    });
    return games.map((g) => g.lineups.filter((l) => l.side === (g.homeTeamId === teamId ? "HOME" : "AWAY")).map((l) => l.name));
  };
  const [lh, la] = await Promise.all([lineups(m.homeTeam.id), lineups(m.awayTeam.id)]);
  return buildCrossReport({ ctx, home, away, rows, lineups: { home: lh, away: la }, absencesKnown: absences > 0 });
}
