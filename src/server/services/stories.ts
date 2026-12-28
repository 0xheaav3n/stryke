import "server-only";
import { db } from "@/server/db";
import { ACTIVE_PROVIDER_ID } from "@/server/data-sources/registry";
import { followedMatchWhere } from "@/server/services/scope";
import { parisDay } from "@/server/services/matches";
import { matchGlance } from "@/server/services/glance";
import { teamColors } from "@/server/services/team-colors";
import { displayColors } from "@/features/matches/crest-colors";
import { legPick, settleByScore } from "@/features/bankroll/combo";
import type { MatchStory, PickResult, TrioStory } from "@/features/home/stories-logic";

const team = { select: { id: true, name: true, shortName: true, crestUrl: true, colors: true } } as const;

/** Couleurs des clubs, sans faire attendre l'accueil : au-delà d'1,5 s, couleurs neutres (elles seront prêtes la fois suivante). */
async function colorsFast(teams: { id: string; crestUrl: string | null; colors: string | null }[]) {
  const slow = new Promise<Record<string, string[]>>((r) => setTimeout(() => r({}), 1500));
  return Promise.race([teamColors(teams).catch(() => ({}) as Record<string, string[]>), slow]);
}

/** Résultat d'un prono : celui du réglage, sinon le score final s'il suffit à le dire. */
function resultOf(leg: { market: string; selection: string; result: string | null }, m: { status: string; homeScore: number | null; awayScore: number | null; htHome: number | null; htAway: number | null }): PickResult {
  if (leg.result === "WON" || leg.result === "LOST" || leg.result === "VOID") return leg.result;
  if (m.status !== "FINISHED" || m.homeScore == null || m.awayScore == null) return null;
  return settleByScore(leg.market, leg.selection, m.homeScore, m.awayScore, m.htHome != null && m.htAway != null ? { h: m.htHome, a: m.htAway } : null);
}

const kindOf = (support: string | null) => {
  try {
    return (support ? (JSON.parse(support) as { kind?: string }).kind : undefined) ?? null;
  } catch {
    return null;
  }
};

/** Stories du jour : un écran par match d'aujourd'hui (heure de Paris), à venir et en direct d'abord ; en tête, le trio du Lab. */
export async function getStories(now = new Date()): Promise<{ stories: MatchStory[]; trio: TrioStory | null }> {
  const rows = await db.match.findMany({
    where: { source: ACTIVE_PROVIDER_ID, ...followedMatchWhere(), kickoff: { gte: new Date(now.getTime() - 14 * 3600_000), lt: new Date(now.getTime() + 24 * 3600_000) } },
    include: { homeTeam: team, awayTeam: team, competition: { select: { name: true } } },
    orderBy: { kickoff: "asc" },
  });
  const today = rows.filter((m) => parisDay(m.kickoff) === parisDay(now) && m.status !== "CANCELLED" && m.status !== "POSTPONED");
  if (!today.length) return { stories: [], trio: null };

  const teams = new Map(today.flatMap((m) => [m.homeTeam, m.awayTeam]).map((t) => [t.id, t]));
  const ids = [...teams.keys()];
  const [glance, palette, past, labLegs] = await Promise.all([
    matchGlance(today),
    colorsFast([...teams.values()]),
    db.match.findMany({
      where: { status: "FINISHED", kickoff: { gte: new Date(now.getTime() - 150 * 86400_000), lt: now }, OR: [{ homeTeamId: { in: ids } }, { awayTeamId: { in: ids } }] },
      select: { homeTeamId: true, awayTeamId: true, homeScore: true, awayScore: true },
      orderBy: { kickoff: "desc" },
    }),
    // les pronos du Lab publiés au billet de midi (prono sûr, belle surprise, joueur)
    db.suggestionLeg.findMany({
      where: { matchId: { in: today.map((m) => m.id) }, suggestion: { risk: { startsWith: "LAB_" } } },
      orderBy: { suggestion: { createdAt: "desc" } },
      select: { matchId: true, market: true, selection: true, odds: true, estimatedProbability: true, result: true, suggestion: { select: { support: true, result: true, debateId: true, rationale: true } } },
    }),
  ]);
  // un seul billet par match : le plus récent
  const lab = new Map<string, (typeof labLegs)[number][]>();
  for (const l of labLegs) {
    const cur = lab.get(l.matchId!) ?? [];
    if (cur.length && cur[0]!.suggestion.debateId !== l.suggestion.debateId) continue;
    lab.set(l.matchId!, [...cur, l]);
  }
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

  const colorsOf = (m: (typeof today)[number]) => displayColors(palette[m.homeTeamId] ?? [], palette[m.awayTeamId] ?? []);
  const label = (m: (typeof today)[number]) => `${m.homeTeam.name} – ${m.awayTeam.name}`;
  const safeOf = (m: (typeof today)[number]) => lab.get(m.id)?.find((l) => kindOf(l.suggestion.support) === "sûr") ?? null;

  // trio : les trois pronos sûrs les plus probables du billet
  const trioLegs = today
    .flatMap((m) => {
      const l = safeOf(m);
      return l ? [{ m, l }] : [];
    })
    .sort((a, b) => (b.l.estimatedProbability ?? 0) - (a.l.estimatedProbability ?? 0))
    .slice(0, 3)
    .sort((a, b) => a.m.kickoff.getTime() - b.m.kickoff.getTime())
    .map(({ m, l }) => {
      const c = colorsOf(m);
      return {
        matchId: m.id,
        kickoff: m.kickoff.toISOString(),
        matchLabel: label(m),
        competition: m.competition.name,
        market: l.market,
        selection: l.selection,
        label: legPick(label(m), l.market, l.selection),
        odds: l.odds,
        probability: l.estimatedProbability,
        result: resultOf({ ...l, result: l.result ?? l.suggestion.result }, m),
        status: m.status,
        minute: m.minute,
        score: m.homeScore != null && m.awayScore != null ? ([m.homeScore, m.awayScore] as [number, number]) : null,
        home: { name: m.homeTeam.name, short: m.homeTeam.shortName, crest: m.homeTeam.crestUrl, color: c.home },
        away: { name: m.awayTeam.name, short: m.awayTeam.shortName, crest: m.awayTeam.crestUrl, color: c.away },
      };
    });
  const trio: TrioStory | null =
    trioLegs.length === 3
      ? {
          legs: trioLegs,
          odds: Math.round(trioLegs.reduce((o, l) => o * l.odds, 1) * 100) / 100,
          probability: trioLegs.every((l) => l.probability != null) ? trioLegs.reduce((p, l) => p * l.probability!, 1) : null,
        }
      : null;

  const rank = (s: string) => (s === "LIVE" ? 0 : s === "SCHEDULED" ? 1 : 2);
  const stories = today
    .sort((a, b) => rank(a.status) - rank(b.status) || a.kickoff.getTime() - b.kickoff.getTime() || Number(!!glance[b.id]?.pick) - Number(!!glance[a.id]?.pick))
    .map((m) => {
      const c = colorsOf(m);
      const g = glance[m.id];
      const safe = safeOf(m);
      const result = (l: (typeof labLegs)[number]) => resultOf({ ...l, result: l.result ?? l.suggestion.result }, m);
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
        // prono sûr du billet s'il existe (avec son résultat), sinon le dernier prono du Lab
        pick: safe ? { label: legPick(label(m), safe.market, safe.selection), probability: safe.estimatedProbability, odds: safe.odds, why: safe.suggestion.rationale || null, result: result(safe) } : (g?.pick ?? null),
        others: (lab.get(m.id) ?? []).filter((l) => l !== safe).map((l) => ({ label: legPick(label(m), l.market, l.selection), odds: l.odds, result: result(l) })),
      } satisfies MatchStory;
    });
  return { stories, trio };
}
