import "server-only";
import { db } from "@/server/db";
import { ACTIVE_PROVIDER_ID } from "./registry";
import { followedMatchWhere } from "@/server/services/scope";
import { getJson } from "./real/http";
import { ESPN_BASE, type EspnScoreboard } from "./real/espn";
import { ESPN_SLUG, findEvent, keepProgress, liveUpdateOf } from "./real/live-espn-core";
import { finishSync } from "./real/steps";

/**
 * Direct par ESPN : pour chaque match en cours (ou sur le point de commencer, ou terminé depuis peu sans buteurs),
 * récupère le tableau ESPN de sa compétition et met à jour statut, score, minute et buteurs du match en base.
 * Un appel par compétition concernée. Rien n'est créé : seuls les matchs déjà en base sont mis à jour.
 */
export async function espnLiveTick(now = new Date()): Promise<{ ran: boolean; changed: boolean; finished: number; error: string | null }> {
  const rows = await db.match.findMany({
    where: {
      source: ACTIVE_PROVIDER_ID,
      ...followedMatchWhere(),
      OR: [
        { status: "LIVE" },
        { status: "SCHEDULED", kickoff: { gte: new Date(now.getTime() - 4 * 3600_000), lte: new Date(now.getTime() + 5 * 60_000) } },
        { status: "FINISHED", kickoff: { gte: new Date(now.getTime() - 5 * 3600_000) } },
      ],
    },
    include: {
      competition: { select: { sourceRef: true } },
      homeTeam: { select: { name: true, aliases: true } },
      awayTeam: { select: { name: true, aliases: true } },
      events: { where: { type: "GOAL" }, select: { minute: true, side: true, player: true, detail: true } },
    },
  });
  // terminés : seulement ceux dont les buteurs manquent encore
  const todo = rows.filter((m) => m.status !== "FINISHED" || ((m.homeScore ?? 0) + (m.awayScore ?? 0) > m.events.length));
  if (!todo.length) return { ran: false, changed: false, finished: 0, error: null };

  const code = (ref: string) => ref.replace(/^fd-c-/, "");
  const dateOf = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
  const wanted = new Map<string, Set<string>>();
  for (const m of todo) {
    const slug = ESPN_SLUG[code(m.competition.sourceRef)];
    if (!slug) continue;
    wanted.set(slug, (wanted.get(slug) ?? new Set()).add(dateOf(m.kickoff)));
  }
  const boards = new Map<string, EspnScoreboard["events"]>();
  const errors: string[] = [];
  await Promise.all(
    [...wanted.entries()].flatMap(([slug, dates]) =>
      [...dates].map(async (d) => {
        try {
          const { data } = await getJson<EspnScoreboard>(`${ESPN_BASE}/site/v2/sports/soccer/${slug}/scoreboard?dates=${d}`, { source: "ESPN", noWait: true });
          boards.set(slug, [...(boards.get(slug) ?? []), ...(data.events ?? [])]);
        } catch (e) {
          errors.push(e instanceof Error ? e.message : String(e));
        }
      }),
    ),
  );

  let changed = false;
  let finished = 0;
  const split = (a: string | null) => (a ? a.split("|").filter(Boolean) : []);
  for (const m of todo) {
    const events = boards.get(ESPN_SLUG[code(m.competition.sourceRef)] ?? "") ?? [];
    const ev = findEvent({ id: m.id, sourceRef: m.sourceRef, kickoff: m.kickoff, home: { name: m.homeTeam.name, aliases: split(m.homeTeam.aliases) }, away: { name: m.awayTeam.name, aliases: split(m.awayTeam.aliases) } }, events);
    const u = ev ? liveUpdateOf(ev) : null;
    if (!u || u.status === "POSTPONED" || u.status === "CANCELLED") continue;
    const next = keepProgress(
      { status: m.status, homeScore: m.homeScore, awayScore: m.awayScore },
      { status: u.status, homeScore: u.homeScore, awayScore: u.awayScore },
    );
    const advanced = next.status === u.status;
    const data = {
      status: next.status,
      homeScore: next.homeScore,
      awayScore: next.awayScore,
      livePhase: advanced && u.status === "LIVE" ? u.phase : next.status === "LIVE" ? m.livePhase : null,
      minute: advanced && u.status === "LIVE" ? u.minute : next.status === "LIVE" ? m.minute : null,
      injuryTime: advanced && u.status === "LIVE" ? u.injuryTime : next.status === "LIVE" ? m.injuryTime : null,
      sourceUpdatedAt: now,
    };
    const differs = data.status !== m.status || data.homeScore !== m.homeScore || data.awayScore !== m.awayScore || data.minute !== m.minute || data.livePhase !== m.livePhase;
    await db.match.update({ where: { id: m.id }, data });
    if (differs) changed = true;
    if (data.status === "FINISHED" && m.status !== "FINISHED") finished++;
    // buteurs : remplacés quand la liste ESPN change (jamais vidés si ESPN n'en donne pas)
    const key = (g: { minute: number; side: string; player: string; detail: string | null }) => `${g.minute}|${g.side}|${g.player}|${g.detail ?? ""}`;
    if (u.goals.length && u.goals.map(key).join(";") !== m.events.map(key).join(";")) {
      await db.$transaction([
        db.matchEvent.deleteMany({ where: { matchId: m.id, type: "GOAL" } }),
        db.matchEvent.createMany({ data: u.goals.map((g) => ({ matchId: m.id, type: "GOAL", minute: g.minute, side: g.side, player: g.player, detail: g.detail })) }),
      ]);
      changed = true;
    }
  }
  if (finished) await finishSync(db); // règle les paris suivis des matchs terminés
  return { ran: true, changed, finished, error: errors.length && !boards.size ? errors[0]! : null };
}
