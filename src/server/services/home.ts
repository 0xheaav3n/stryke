import "server-only";
import { db } from "@/server/db";
import { betProfit, summarize } from "@/features/bankroll/calc";
import { DEFAULT_INITIAL_CAPITAL } from "@/lib/config";
import { pickFeatured, strikes } from "@/features/home/logic";
import { followedMatchWhere } from "@/server/services/scope";
import { ACTIVE_PROVIDER_ID } from "@/server/data-sources/registry";
import { parisDay } from "@/server/services/matches";

/** Dernière ouverture de la carte « Bilan » fermée par l'utilisateur. */
export const BILAN_SEEN_KEY = "home-bilan-seen";

const team = { select: { id: true, name: true, shortName: true, crestUrl: true, colors: true } } as const;

/** Match phare du jour : affiche choisie par l'application, avec les places au classement. */
async function featured(now: Date) {
  const start = new Date(now.getTime() - 14 * 3600_000);
  const end = new Date(now.getTime() + 24 * 3600_000);
  const rows = await db.match.findMany({
    where: { source: ACTIVE_PROVIDER_ID, ...followedMatchWhere(), kickoff: { gte: start, lt: end } },
    include: { homeTeam: team, awayTeam: team, competition: { select: { name: true, sourceRef: true } } },
  });
  const today = rows.filter((m) => parisDay(m.kickoff) === parisDay(now));
  const pool = today.length ? today : rows.filter((m) => m.kickoff > now);
  if (!pool.length) return null;
  const standings = await db.standing.findMany({
    where: { OR: pool.flatMap((m) => [{ competitionId: m.competitionId, teamId: m.homeTeamId }, { competitionId: m.competitionId, teamId: m.awayTeamId }]) },
    select: { competitionId: true, teamId: true, position: true },
  });
  const pos = (c: string, t: string) => standings.find((s) => s.competitionId === c && s.teamId === t)?.position ?? null;
  const pick = pickFeatured(
    pool.map((m) => ({ ...m, competitionCode: m.competition.sourceRef.replace(/^fd-c-/, ""), positions: [pos(m.competitionId, m.homeTeamId), pos(m.competitionId, m.awayTeamId)] as [number | null, number | null] })),
  );
  return pick;
}

export type FeaturedMatch = NonNullable<Awaited<ReturnType<typeof featured>>>;

/**
 * Accueil : match phare, suivi (paris en cours, série, capital suivi, dernier bilan) et carte « Bilan »
 * des paris réglés depuis la dernière fermeture de la carte.
 */
export async function getHome(now = new Date()) {
  const [settings, bets, seenRow, top] = await Promise.all([
    db.bankrollSettings.findUnique({ where: { id: 1 } }),
    db.bet.findMany({
      where: { isDemo: false },
      orderBy: { placedAt: "desc" },
      include: { legs: { orderBy: { position: "asc" }, include: { match: { select: { status: true, homeScore: true, awayScore: true, kickoff: true, minute: true, livePhase: true } } } } },
    }),
    db.appState.findUnique({ where: { key: BILAN_SEEN_KEY } }),
    featured(now),
  ]);
  const summary = summarize(settings?.initialCapital ?? DEFAULT_INITIAL_CAPITAL, bets);
  const streak = strikes(bets);
  const pending = bets.filter((b) => b.status === "PENDING");
  const settled = bets.filter((b) => b.settledAt && (b.status === "WON" || b.status === "LOST" || b.status === "VOID"));

  // dernier jour avec des paris réglés
  const lastDayKey = settled.length ? parisDay(settled.reduce((a, b) => (b.settledAt! > a ? b.settledAt! : a), settled[0]!.settledAt!)) : null;
  const lastDayBets = lastDayKey ? settled.filter((b) => parisDay(b.settledAt!) === lastDayKey) : [];
  const lastDay = lastDayKey ? { day: lastDayKey, ...summarizeDay(lastDayBets) } : null;

  // carte « Bilan » : paris réglés depuis la dernière fermeture (au plus 3 jours en arrière)
  const seen = seenRow ? new Date(seenRow.value) : new Date(now.getTime() - 24 * 3600_000);
  const floor = new Date(Math.max(seen.getTime(), now.getTime() - 3 * 86400_000));
  const fresh = settled.filter((b) => b.settledAt! > floor);
  const bilan = fresh.length ? { bets: fresh, ...summarizeDay(fresh) } : null;

  // courbe du capital (paris réglés, dans l'ordre) et résultat des 7 derniers jours
  const initial = settings?.initialCapital ?? DEFAULT_INITIAL_CAPITAL;
  const ordered = [...settled].sort((a, b) => a.settledAt!.getTime() - b.settledAt!.getTime());
  let run = initial;
  const curve = [initial, ...ordered.map((b) => (run = Math.round((run + betProfit(b)) * 100) / 100))].slice(-40);
  const weekAgo = now.getTime() - 7 * 86400_000;
  const week = Math.round(ordered.filter((b) => b.settledAt!.getTime() > weekAgo).reduce((a, b) => a + betProfit(b), 0) * 100) / 100;

  return { featured: top, summary, streak, pending, lastDay, bilan, curve, week, currency: settings?.currency ?? "EUR" };
}

function summarizeDay(bets: { status: string; stake: number; odds: number; settledOdds: number | null; freebet?: boolean }[]) {
  const s = summarize(0, bets as Parameters<typeof summarize>[1]);
  return { won: s.won, lost: s.lost, voids: s.void, profit: s.profit };
}
