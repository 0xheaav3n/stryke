import type { PrismaClient } from "@/generated/prisma/client";
import { localCrest } from "./crests";
import type { FootballDataProvider, FetchWindow } from "./types";
import { ProviderSnapshotSchema } from "@/server/validation/provider";
import { settleFromResults } from "./settle";
import type { ProviderSnapshot } from "@/server/validation/provider";
import { keepProgress } from "./real/live-espn-core";
import { deleteInStatements, insertStatements, runStatements, updateInStatements, upsertStatements, type Statement } from "./bulk";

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
    await writeSnapshot(db, snap, { source: provider.info.id, isDemo: provider.info.isFictional, fetchedAt: now });

    // Règlement automatique des sélections en attente à partir des scores finaux réels
    const settled = provider.info.isFictional ? 0 : await settleFromResults(db);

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
  return { from: new Date(now.getTime() - 14 * 86400_000), to: new Date(now.getTime() + 14 * 86400_000) }; // 14 jours à venir : tout le calendrier affiché
}

/**
 * Enregistre un instantané (complet ou partiel) en quelques requêtes groupées, dans une transaction.
 * Les cotes d'un match ne sont remplacées que si l'instantané en apporte (odds ≠ null) ;
 * statistiques, évènements et compositions seulement s'ils sont fournis.
 */
export async function writeSnapshot(db: PrismaClient, snap: ProviderSnapshot, meta: { source: string; isDemo: boolean; fetchedAt: Date }) {
  const { source: src, isDemo, fetchedAt } = meta;
  const id = (ref: string) => `${src}:${ref}`;
  const st: Statement[] = [];

  st.push(...upsertStatements("Competition", snap.competitions.map((c) => ({ id: id(c.ref), source: src, sourceRef: c.ref, name: c.name, country: c.country ?? null, isDemo, fetchedAt })), ["id"]));
  st.push(
    ...upsertStatements(
      "Team",
      snap.teams.map((t) => ({
        id: id(t.ref),
        source: src,
        sourceRef: t.ref,
        name: t.name,
        shortName: t.shortName,
        country: t.country ?? null,
        aliases: t.aliases?.length ? [...new Set(t.aliases)].join("|") : null,
        crestUrl: (isDemo ? null : localCrest({ ref: t.ref, name: t.name, shortName: t.shortName, aliases: t.aliases, country: t.country })) ?? t.crest ?? null,
        isDemo,
        fetchedAt,
      })),
      ["id"],
      { keepIfNull: ["aliases", "crestUrl"] },
    ),
  );
  // une source en différé ne fait jamais reculer un match déjà plus avancé en base (statut, score)
  const existing = new Map(
    (
      await db.match.findMany({
        where: { id: { in: snap.matches.map((m) => id(m.ref)) }, status: { in: ["LIVE", "FINISHED"] } },
        select: { id: true, status: true, homeScore: true, awayScore: true, livePhase: true, minute: true, injuryTime: true },
      })
    ).map((r) => [r.id, r]),
  );
  st.push(
    ...upsertStatements(
      "Match",
      snap.matches.map((raw) => {
        const prev = existing.get(id(raw.ref));
        const kept = prev ? keepProgress(prev, { status: raw.status as string, homeScore: raw.homeScore ?? null, awayScore: raw.awayScore ?? null }) : null;
        const m =
          kept && prev && kept.status === prev.status && raw.status !== prev.status
            ? { ...raw, status: prev.status as typeof raw.status, homeScore: prev.homeScore, awayScore: prev.awayScore, live: prev.status === "LIVE" ? { ...(raw.live ?? {}), phase: prev.livePhase, minute: prev.minute, injuryTime: prev.injuryTime } : null }
            : kept
              ? {
                  ...raw,
                  homeScore: kept.homeScore,
                  awayScore: kept.awayScore,
                  // source sans minute de jeu (football-data.org) : la minute connue (ESPN) est conservée
                  live: raw.status === "LIVE" && prev?.status === "LIVE" && raw.live && raw.live.minute == null ? { ...raw.live, minute: prev.minute, injuryTime: prev.injuryTime } : raw.live,
                }
              : raw;
        return {
        id: id(m.ref),
        source: src,
        sourceRef: m.ref,
        competitionId: id(m.competitionRef),
        homeTeamId: id(m.homeTeamRef),
        awayTeamId: id(m.awayTeamRef),
        kickoff: m.kickoff,
        status: m.status,
        round: m.round ?? null,
        venue: m.venue ?? null,
        homeScore: m.homeScore ?? null,
        awayScore: m.awayScore ?? null,
        livePhase: m.live?.phase ?? null,
        minute: m.live?.minute ?? null,
        injuryTime: m.live?.injuryTime ?? null,
        htHome: m.live?.htHome ?? null,
        htAway: m.live?.htAway ?? null,
        sourceUpdatedAt: m.live?.sourceUpdatedAt ?? null,
        isDemo,
        fetchedAt,
      };
      }),
      ["id"],
    ),
  );

  // Détails fournis : l'instantané le plus récent fait foi.
  for (const [table, key] of [["MatchStat", "stats"], ["MatchEvent", "events"], ["LineupPlayer", "lineups"]] as const) {
    const withDetails = snap.matches.filter((m) => m[key].length);
    if (!withDetails.length) continue;
    st.push(...deleteInStatements(table, "matchId", withDetails.map((m) => id(m.ref))));
    st.push(...insertStatements(table, withDetails.flatMap((m) => (m[key] as SqlLike[]).map((row) => ({ ...row, matchId: id(m.ref) })))));
  }

  const withOdds = snap.matches.filter((m) => m.odds !== null);
  if (withOdds.length) st.push(...oddsStatements(withOdds.map((m) => ({ matchId: id(m.ref), odds: m.odds ?? [] })), { isDemo, fetchedAt }));

  st.push(
    ...upsertStatements(
      "Standing",
      (snap.standings ?? []).map(({ competitionRef, teamRef, ...rest }) => ({
        competitionId: id(competitionRef),
        teamId: id(teamRef),
        position: rest.position,
        played: rest.played,
        won: rest.won,
        draw: rest.draw,
        lost: rest.lost,
        goalsFor: rest.goalsFor,
        goalsAgainst: rest.goalsAgainst,
        points: rest.points,
        form: rest.form ?? null,
        source: src,
        fetchedAt,
      })),
      ["competitionId", "teamId"],
    ),
  );

  await runStatements(db, st);
}

type SqlLike = Record<string, string | number | boolean | Date | null | undefined>;

/** Remplace les cotes de chaque match (liste vide = plus de cote) et date leur récupération. */
/** Marchés « étendus » (récupérés à part, au lancement d'une analyse) : jamais effacés par la mise à jour des cotes principales. */
export const EXTENDED_MARKETS = ["Double chance", "Les deux équipes marquent", "Buteur"] as const;
const extendedIn = (not: boolean) => ({ sql: `"market" ${not ? "NOT " : ""}IN (${EXTENDED_MARKETS.map(() => "?").join(", ")})`, params: [...EXTENDED_MARKETS] });

export function oddsStatements(
  items: { matchId: string; odds: NonNullable<ProviderSnapshot["matches"][number]["odds"]> }[],
  meta: { isDemo: boolean; fetchedAt: Date; /** true : ne remplace que les marchés étendus */ extended?: boolean },
): Statement[] {
  const ids = items.map((i) => i.matchId);
  return [
    ...deleteInStatements("OddsQuote", "matchId", ids, 500, extendedIn(!meta.extended)),
    ...insertStatements(
      "OddsQuote",
      items.flatMap((i) =>
        i.odds.map((o) => ({
          matchId: i.matchId,
          market: o.market,
          selection: o.selection,
          price: o.price,
          bookmaker: o.bookmaker,
          avgPrice: o.avgPrice ?? null,
          winamax: o.winamax ?? null,
          betclic: o.betclic ?? null,
          books: o.books ?? null,
          isDemo: meta.isDemo,
          fetchedAt: meta.fetchedAt,
        })),
      ),
    ),
    ...(meta.extended ? [] : updateInStatements("Match", { oddsFetchedAt: meta.fetchedAt }, "id", ids)),
  ];
}
