import "server-only";
import { db } from "@/server/db";

export type FavoriteKind = "TEAM" | "COMPETITION";

/** Équipes et ligues suivies (vide si la table n'existe pas encore). */
export async function getFavorites(): Promise<{ teams: Set<string>; competitions: Set<string> }> {
  const rows = await db.favorite.findMany({ orderBy: { createdAt: "asc" } }).catch(() => []);
  return { teams: new Set(rows.filter((r) => r.kind === "TEAM").map((r) => r.refId)), competitions: new Set(rows.filter((r) => r.kind === "COMPETITION").map((r) => r.refId)) };
}

/** « Mes équipes » de l'accueil : les clubs suivis et leurs 4 prochains matchs (ou en cours). */
export async function getMyTeams(now = new Date()) {
  const { teams } = await getFavorites();
  if (!teams.size) return null;
  const ids = [...teams];
  const [clubs, matches] = await Promise.all([
    db.team.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, shortName: true, crestUrl: true } }),
    db.match.findMany({
      where: { isDemo: false, OR: [{ homeTeamId: { in: ids } }, { awayTeamId: { in: ids } }], AND: [{ OR: [{ status: "LIVE" }, { status: "SCHEDULED", kickoff: { gte: new Date(now.getTime() - 3 * 3600_000) } }] }] },
      orderBy: { kickoff: "asc" },
      take: 4,
      select: {
        id: true,
        kickoff: true,
        status: true,
        minute: true,
        homeScore: true,
        awayScore: true,
        competition: { select: { name: true } },
        homeTeam: { select: { id: true, name: true, shortName: true, crestUrl: true } },
        awayTeam: { select: { id: true, name: true, shortName: true, crestUrl: true } },
        odds: { where: { market: "1X2" }, select: { selection: true, price: true } },
      },
    }),
  ]);
  return { clubs: ids.map((id) => clubs.find((c) => c.id === id)).filter((c): c is NonNullable<typeof c> => !!c), matches, teams };
}
