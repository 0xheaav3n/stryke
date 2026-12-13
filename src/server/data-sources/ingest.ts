import type { PrismaClient } from "@/generated/prisma/client";
import type { FootballDataProvider, FetchWindow } from "./types";
import { ProviderSnapshotSchema } from "@/server/validation/provider";
import { settleFromResults } from "./settle";

/**
 * Récupère un instantané chez un fournisseur, le valide avec Zod, puis
 * l'enregistre dans SQLite avec la source et l'horodatage de récupération.
 * Reçoit le client Prisma en paramètre pour être utilisable par le seed et par le serveur.
 */
export async function ingestFromProvider(
  db: PrismaClient,
  provider: FootballDataProvider,
  window: FetchWindow,
  now = new Date(),
  opts: { forceOdds?: boolean; /** rafraîchissement du direct : pas d'entrée dans l'historique des synchronisations */ quiet?: boolean } = {},
) {
  const log = opts.quiet ? null : await db.syncLog.create({ data: { source: provider.info.id, startedAt: now } });
  try {
    const last = await db.match.findFirst({ where: { source: provider.info.id, oddsFetchedAt: { not: null } }, orderBy: { oddsFetchedAt: "desc" }, select: { oddsFetchedAt: true } });
    const raw = await provider.fetchSnapshot(window, now, { lastOddsFetch: last?.oddsFetchedAt ?? null, forceOdds: opts.forceOdds });
    const parsed = ProviderSnapshotSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`Données du fournisseur invalides : ${parsed.error.issues.slice(0, 3).map((i) => i.message).join(" ; ")}`);
    }
    const snap = parsed.data;
    const src = provider.info.id;
    const isDemo = provider.info.isFictional;
    const id = (ref: string) => `${src}:${ref}`;
    const fetchedAt = now;

    await db.$transaction(async (tx) => {
      for (const c of snap.competitions) {
        const data = { source: src, sourceRef: c.ref, name: c.name, country: c.country, isDemo, fetchedAt };
        await tx.competition.upsert({ where: { id: id(c.ref) }, create: { id: id(c.ref), ...data }, update: data });
      }
      for (const t of snap.teams) {
        const data = { source: src, sourceRef: t.ref, name: t.name, shortName: t.shortName, country: t.country, aliases: t.aliases?.length ? [...new Set(t.aliases)].join("|") : undefined, crestUrl: t.crest ?? undefined, isDemo, fetchedAt };
        await tx.team.upsert({ where: { id: id(t.ref) }, create: { id: id(t.ref), ...data }, update: data });
      }
      for (const m of snap.matches) {
        const matchId = id(m.ref);
        const data = {
          source: src,
          sourceRef: m.ref,
          competitionId: id(m.competitionRef),
          homeTeamId: id(m.homeTeamRef),
          awayTeamId: id(m.awayTeamRef),
          kickoff: m.kickoff,
          status: m.status,
          round: m.round,
          venue: m.venue,
          homeScore: m.homeScore,
          awayScore: m.awayScore,
          livePhase: m.live?.phase ?? null,
          minute: m.live?.minute ?? null,
          injuryTime: m.live?.injuryTime ?? null,
          htHome: m.live?.htHome ?? null,
          htAway: m.live?.htAway ?? null,
          sourceUpdatedAt: m.live?.sourceUpdatedAt ?? null,
          isDemo,
          fetchedAt,
        };
        await tx.match.upsert({ where: { id: matchId }, create: { id: matchId, ...data }, update: data });
        // Les détails sont remplacés en bloc : l'instantané le plus récent fait foi.
        await tx.matchStat.deleteMany({ where: { matchId } });
        await tx.matchEvent.deleteMany({ where: { matchId } });
        await tx.lineupPlayer.deleteMany({ where: { matchId } });
        if (m.odds !== null) await tx.oddsQuote.deleteMany({ where: { matchId } });
        if (m.stats.length) await tx.matchStat.createMany({ data: m.stats.map((s) => ({ ...s, matchId })) });
        if (m.events.length) await tx.matchEvent.createMany({ data: m.events.map((e) => ({ ...e, matchId })) });
        if (m.lineups.length) await tx.lineupPlayer.createMany({ data: m.lineups.map((p) => ({ ...p, matchId })) });
        if (m.odds?.length) {
          await tx.oddsQuote.createMany({
            data: m.odds.map((o) => ({ ...o, avgPrice: o.avgPrice ?? null, books: o.books ?? null, matchId, isDemo, fetchedAt })),
          });
        }
        if (m.odds !== null) await tx.match.update({ where: { id: matchId }, data: { oddsFetchedAt: fetchedAt } });
      }
      for (const st of snap.standings ?? []) {
        const { competitionRef, teamRef, ...rest } = st;
        const competitionId = id(competitionRef);
        const teamId = id(teamRef);
        const data = { ...rest, source: src, fetchedAt };
        await tx.standing.upsert({
          where: { competitionId_teamId: { competitionId, teamId } },
          create: { competitionId, teamId, ...data },
          update: data,
        });
      }
    });

    // Règlement automatique des sélections en attente à partir des scores finaux réels
    const settled = isDemo ? 0 : await settleFromResults(db);

    if (log) await db.syncLog.update({
      where: { id: log.id },
      data: { finishedAt: new Date(), ok: true, matches: snap.matches.length, message: [...(snap.notes ?? []), settled ? `${settled} sélection(s) réglée(s) automatiquement.` : null].filter(Boolean).join(" ") || null },
    });
    return { ok: true as const, matches: snap.matches.length, settled };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (log) await db.syncLog.update({ where: { id: log.id }, data: { finishedAt: new Date(), ok: false, message } });
    return { ok: false as const, error: message };
  }
}

/** Fenêtre par défaut : 14 jours passés, 7 jours à venir. */
export function defaultWindow(now = new Date()): FetchWindow {
  return { from: new Date(now.getTime() - 14 * 86400_000), to: new Date(now.getTime() + 7 * 86400_000) };
}
