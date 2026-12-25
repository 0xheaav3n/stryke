import "server-only";
import { db } from "@/server/db";
import { ACTIVE_PROVIDER_ID } from "@/server/data-sources/registry";
import { followedMatchWhere } from "@/server/services/scope";
import { parisDay } from "@/server/services/matches";
import { matchGlance } from "@/server/services/glance";
import { teamColors } from "@/server/services/team-colors";
import { displayColors } from "@/features/matches/crest-colors";
import type { MatchStory } from "@/features/home/stories-logic";

const team = { select: { id: true, name: true, shortName: true, crestUrl: true, colors: true } } as const;

/** Couleurs des clubs, sans faire attendre l'accueil : au-delà d'1,5 s, couleurs neutres (elles seront prêtes la fois suivante). */
async function colorsFast(teams: { id: string; crestUrl: string | null; colors: string | null }[]) {
  const slow = new Promise<Record<string, string[]>>((r) => setTimeout(() => r({}), 1500));
  return Promise.race([teamColors(teams).catch(() => ({}) as Record<string, string[]>), slow]);
}

/** Stories du jour : un écran par match d'aujourd'hui (heure de Paris), à venir et en direct d'abord. */
export async function getStories(now = new Date()): Promise<MatchStory[]> {
  const rows = await db.match.findMany({
    where: { source: ACTIVE_PROVIDER_ID, ...followedMatchWhere(), kickoff: { gte: new Date(now.getTime() - 14 * 3600_000), lt: new Date(now.getTime() + 24 * 3600_000) } },
    include: { homeTeam: team, awayTeam: team, competition: { select: { name: true } } },
    orderBy: { kickoff: "asc" },
  });
  const today = rows.filter((m) => parisDay(m.kickoff) === parisDay(now) && m.status !== "CANCELLED" && m.status !== "POSTPONED");
  if (!today.length) return [];

  const teams = new Map(today.flatMap((m) => [m.homeTeam, m.awayTeam]).map((t) => [t.id, t]));
  const ids = [...teams.keys()];
  const [glance, palette, past] = await Promise.all([
    matchGlance(today),
    colorsFast([...teams.values()]),
    db.match.findMany({
      where: { status: "FINISHED", kickoff: { gte: new Date(now.getTime() - 150 * 86400_000), lt: now }, OR: [{ homeTeamId: { in: ids } }, { awayTeamId: { in: ids } }] },
      select: { homeTeamId: true, awayTeamId: true, homeScore: true, awayScore: true },
      orderBy: { kickoff: "desc" },
    }),
  ]);
  // forme : 5 derniers résultats, du plus ancien au plus récent
  const form = (id: string) =>
    past
      .filter((p) => (p.homeTeamId === id || p.awayTeamId === id) && p.homeScore != null && p.awayScore != null)
      .slice(0, 5)
      .map((p) => {
        const [f, a] = p.homeTeamId === id ? [p.homeScore!, p.awayScore!] : [p.awayScore!, p.homeScore!];
        return f > a ? "V" : f < a ? "D" : "N";
      })
      .reverse()
      .join("");

  const rank = (s: string) => (s === "LIVE" ? 0 : s === "SCHEDULED" ? 1 : 2);
  return today
    .sort((a, b) => rank(a.status) - rank(b.status) || a.kickoff.getTime() - b.kickoff.getTime() || Number(!!glance[b.id]?.pick) - Number(!!glance[a.id]?.pick))
    .map((m) => {
      const c = displayColors(palette[m.homeTeamId] ?? [], palette[m.awayTeamId] ?? []);
      const g = glance[m.id];
      return {
        id: m.id,
        competition: m.competition.name,
        kickoff: m.kickoff.toISOString(),
        status: m.status,
        minute: m.minute,
        score: m.homeScore != null && m.awayScore != null ? [m.homeScore, m.awayScore] : null,
        home: { name: m.homeTeam.name, short: m.homeTeam.shortName, crest: m.homeTeam.crestUrl, color: c.home, form: form(m.homeTeamId) },
        away: { name: m.awayTeam.name, short: m.awayTeam.shortName, crest: m.awayTeam.crestUrl, color: c.away, form: form(m.awayTeamId) },
        probs: m.status === "SCHEDULED" ? g?.probs ?? null : null,
        pick: g?.pick ?? null,
      } satisfies MatchStory;
    });
}
