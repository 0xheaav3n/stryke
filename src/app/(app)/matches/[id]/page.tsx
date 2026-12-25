import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { LiveRefresher } from "@/features/live/live-refresher";
import { liveLabel, liveSignature } from "@/features/live/labels";
import { ArrowLeft, BrainCircuit, CircleDot, Repeat2, Square } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge, DemoBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Provenance } from "@/components/ui/provenance";
import { FadeIn } from "@/components/ui/fade-in";
import { STATUS_LABEL } from "@/features/matches/match-row";
import { OddsPicker } from "@/features/matches/odds-picker";
import { cn } from "@/lib/cn";
import { getMatch, getMatchContext } from "@/server/services/matches";
import { ensureMatchOdds } from "@/server/data-sources/auto-refresh";
import { headToHead } from "@/server/services/match-facts";
import { MatchContext } from "@/features/matches/match-context";
import { MatchNews } from "@/features/news/match-news";
import { TeamCrest } from "@/components/ui/team-crest";
import { Reveal } from "@/components/ui/reveal";
import { getMatchInsights } from "@/server/services/match-insights";
import { displayColors } from "@/features/matches/crest-colors";
import { MatchTabs } from "@/features/matches/match-tabs";
import { LabPickCard, ScenarioCard } from "@/features/matches/match-overview";
import { SeriesCard } from "@/features/matches/series-card";
import { FaceOff } from "@/features/matches/face-off";
import { DuoBackdrop } from "@/features/matches/duo-backdrop";
import { PlayersCard } from "@/features/matches/players-card";
import { SameMatchCard } from "@/features/matches/same-match-card";
import { MatchSummary } from "@/features/matches/match-summary";

export default function MatchPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <>
      <Reveal
        fallback={
          <div className="space-y-4">
            <Skeleton className="h-48" />
            <Skeleton className="h-64" />
          </div>
        }
      >
        <MatchContent params={params} />
      </Reveal>
    </>
  );
}

async function MatchContent({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  let m = await getMatch(decodeURIComponent(id));
  if (!m) notFound();
  const now = new Date();
  // match proche sans cote : on va les chercher maintenant plutôt que d'attendre la prochaine mise à jour
  if (await ensureMatchOdds({ competitionId: m.competitionId, kickoff: m.kickoff, status: m.status, oddsCount: m.odds.length }, now).catch(() => false)) m = (await getMatch(m.id)) ?? m;
  const finished = m.status === "FINISHED";
  // fin non confirmée par la source bien après la durée possible du match : plus affiché « en cours »
  const staleLive = m.status === "LIVE" && now.getTime() - m.kickoff.getTime() > (m.livePhase === "EXTRA_TIME" || m.livePhase === "PENALTY_SHOOTOUT" ? 200 : 160) * 60_000;
  const isLive = m.status === "LIVE" && !staleLive;
  const hasScore = m.homeScore != null && m.awayScore != null && (finished || m.status === "LIVE");
  const watch = isLive || (m.status === "SCHEDULED" && Math.abs(m.kickoff.getTime() - now.getTime()) < 6 * 3600_000);
  const kickedOffNoLive = m.status === "SCHEDULED" && m.kickoff < now;
  const home = m.lineups.filter((p) => p.side === "HOME");
  const away = m.lineups.filter((p) => p.side === "AWAY");
  const h2h = await headToHead(m.id).catch(() => []);
  const ctx = await getMatchContext({ id: m.id, competitionId: m.competitionId, homeTeamId: m.homeTeamId, awayTeamId: m.awayTeamId, kickoff: m.kickoff, source: m.source });
  const showOdds = m.odds.length > 0 || (m.status === "SCHEDULED" && m.kickoff > now);
  const ins = await getMatchInsights(m);
  const colors = displayColors(ins.colors.home, ins.colors.away);
  const teamOf = (t: typeof m.homeTeam, color: string) => ({ name: t.name, shortName: t.shortName, crestUrl: t.crestUrl, color });
  const homeT = teamOf(m.homeTeam, colors.home);
  const awayT = teamOf(m.awayTeam, colors.away);

  return (
    <div className="space-y-4 lg:space-y-5">
      <FadeIn>
        {/* en-tête « maillot » : diagonale aux couleurs des deux clubs, pleine largeur sur téléphone */}
        <header className="relative -mx-4 -mt-5 overflow-hidden sm:mx-0 sm:mt-0 sm:rounded-3xl sm:border sm:border-line">
          <DuoBackdrop home={colors.home} away={colors.away} />
          <div className="relative flex items-center justify-between gap-2 px-4 pt-3 sm:px-5">
            <Link href="/matches" aria-label="Retour au Match Center" className="grid size-9 place-items-center rounded-full bg-black/35 text-ink backdrop-blur-sm hover:bg-black/50">
              <ArrowLeft className="size-4" />
            </Link>
            <p className="truncate text-xs font-medium text-ink/85">{m.competition.name}{m.round ? ` · ${m.round}` : ""}</p>
            <div className="flex min-w-9 items-center justify-end gap-1.5">
              {m.isDemo && <DemoBadge />}
              {(isLive || staleLive || kickedOffNoLive || m.status !== "SCHEDULED") && (
                <Badge tone={finished ? "neutral" : "accent"}>
                  {isLive ? <><span className="inline-block size-1.5 animate-pulse rounded-full bg-accent" /> <span className="data">{liveLabel(m)}</span></> : staleLive ? "Fin non confirmée" : kickedOffNoLive ? "En attente de la source" : STATUS_LABEL[m.status]}
                </Badge>
              )}
            </div>
          </div>
          <div className="relative grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 pb-9 pt-7 sm:px-8">
            <TeamBlock name={m.homeTeam.name} short={m.homeTeam.shortName} crest={m.homeTeam.crestUrl} />
            <div className="text-center">
              {hasScore ? (
                <p className={cn("figure text-5xl font-semibold tracking-tight", isLive && "text-accent")}>
                  {m.homeScore}<span className="mx-2 text-ink/50">–</span>{m.awayScore}
                </p>
              ) : (
                <p className="figure text-5xl">{new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).format(m.kickoff)}</p>
              )}
              <p className="mt-1 text-xs text-ink/75">{new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Paris" }).format(m.kickoff)}</p>
              {m.htHome != null && m.htAway != null && (finished || isLive) && <p className="data mt-0.5 text-[11px] text-ink/70">MT {m.htHome}–{m.htAway}</p>}
              {watch && <LiveRefresher matchId={m.id} signature={liveSignature(m)} />}
            </div>
            <TeamBlock name={m.awayTeam.name} short={m.awayTeam.shortName} crest={m.awayTeam.crestUrl} />
          </div>
          <div className="relative flex items-center justify-between gap-3 px-4 pb-3 sm:px-5">
            <Provenance source={m.source.toUpperCase()} fetchedAt={m.fetchedAt} isDemo={m.isDemo} />
            <Link href="/lab" className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-black/35 px-3 py-1.5 text-xs text-ink backdrop-blur-sm hover:bg-black/50">
              <BrainCircuit className="size-3.5" /> Lab
            </Link>
          </div>
        </header>
      </FadeIn>

      <MatchTabs
        tabs={[
          {
            id: "apercu",
            label: "Aperçu",
            content: (
              <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2 lg:gap-5">
                <div className="lg:col-span-2">
                  <MatchSummary
                    home={homeT}
                    away={awayT}
                    games={{ home: ins.home.games, away: ins.away.games }}
                    players={{ home: ins.home.players.map((p) => ({ name: p.profile.name, games: p.games })), away: ins.away.players.map((p) => ({ name: p.profile.name, games: p.games })) }}
                    expectedGoals={m.status === "SCHEDULED" ? (ins.scenario?.expectedGoals ?? null) : null}
                    positions={[ctx.home?.position ?? null, ctx.away?.position ?? null]}
                    pick={ins.picks[0] ? { pick: ins.picks[0].pick, probability: ins.picks[0].probability, odds: ins.picks[0].odds, value: ins.picks[0].value, expectedValue: ins.picks[0].expectedValue } : null}
                  />
                  <p className="mb-1 mt-8 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-3">Le Lab · scénario</p>
                </div>
                {ins.scenario && <ScenarioCard s={ins.scenario} home={homeT} away={awayT} colors={colors} />}
                <LabPickCard picks={ins.picks} />
                {ins.scenario?.matrix && m.status === "SCHEDULED" && (
                  <SameMatchCard matrix={ins.scenario.matrix} home={m.homeTeam.shortName.length > 3 ? m.homeTeam.shortName : m.homeTeam.name} away={m.awayTeam.shortName.length > 3 ? m.awayTeam.shortName : m.awayTeam.name} odds={m.odds.map((o) => ({ market: o.market, selection: o.selection, price: o.price }))} />
                )}
                <MatchContext ctx={ctx} h2h={h2h} home={m.homeTeam} away={m.awayTeam} competition={m.competition.name} />
                <div className="lg:col-span-2">
                  <Suspense fallback={<Skeleton className="h-40" />}>
                    <MatchNews matchId={m.id} homeId={m.homeTeamId} awayId={m.awayTeamId} />
                  </Suspense>
                </div>
              </div>
            ),
          },
          {
            id: "series",
            label: "Séries",
            content: <SeriesCard home={homeT} away={awayT} data={{ home: ins.home, away: ins.away }} />,
          },
          ...(m.status !== "FINISHED"
            ? [{ id: "joueurs", label: "Joueurs", content: <PlayersCard home={homeT} away={awayT} players={ins.players} /> }]
            : []),
          {
            id: "duel",
            label: "Face-à-face",
            content: (
              <FaceOff
                home={homeT}
                away={awayT}
                games={{ home: ins.home.games, away: ins.away.games }}
                players={{ home: ins.home.players.map((p) => p.profile), away: ins.away.players.map((p) => p.profile) }}
                averages={ins.averages}
              />
            ),
          },
          ...(m.stats.length > 0 || m.events.length > 0
            ? [
                {
                  id: "stats",
                  label: finished || isLive ? "Stats du match" : "Stats",
                  content: (
                    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2 lg:gap-5">
                      {m.stats.length > 0 && (
                        <Card>
                          <CardHeader title="Statistiques collectives" />
                          <div className="space-y-4 p-4 sm:p-5">
                            {m.stats.map((s) => <StatBar key={s.id} label={s.label} home={s.home} away={s.away} unit={s.unit} colors={colors} />)}
                          </div>
                        </Card>
                      )}
                      {m.events.length > 0 && (
                        <Card>
                          <CardHeader title="Événements" />
                          <ol className="relative space-y-2.5 p-4 sm:p-5">
                            {m.events.map((e) => (
                              <li key={e.id} className={cn("flex items-center gap-2.5 text-sm", e.side === "AWAY" && "flex-row-reverse text-right")}>
                                <span className="data w-8 shrink-0 text-center text-xs text-ink-3">{e.minute}&apos;</span>
                                <EventIcon type={e.type} />
                                <span className="min-w-0">
                                  <span className="block truncate">{e.player}</span>
                                  {e.detail && <span className="block truncate text-[11px] text-ink-3">{e.detail}</span>}
                                </span>
                              </li>
                            ))}
                          </ol>
                        </Card>
                      )}
                    </div>
                  ),
                },
              ]
            : []),
          ...(m.lineups.length > 0
            ? [
                {
                  id: "compos",
                  label: "Compos",
                  content: (
                    <Card>
                      <CardHeader title="Compositions" />
                      <div className="grid grid-cols-2 gap-4 p-4 sm:p-5">
                        {[
                          { team: m.homeTeam, list: home, formation: m.homeFormation, color: colors.home },
                          { team: m.awayTeam, list: away, formation: m.awayFormation, color: colors.away },
                        ].map(({ team, list, formation, color }) => (
                          <div key={team.id} className="min-w-0">
                            <p className="mb-1 flex items-center gap-1.5 truncate text-xs font-medium text-ink-2">
                              <i className="size-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
                              {team.name}
                            </p>
                            {formation && <p className="data mb-2 text-[11px] text-ink-3">{formation}</p>}
                            <ul className="space-y-1.5">
                              {list.map((p, i) => (
                                <li key={p.id} className={cn("flex items-center gap-2 text-xs", !p.starter && "text-ink-3", !p.starter && list[i - 1]?.starter && "mt-3 border-t border-line pt-3")}>
                                  <span className="tabular w-5 text-right text-ink-3">{p.number}</span>
                                  <span className="w-7 text-[10px] text-ink-3">{p.position === "SUB" ? "" : p.position}</span>
                                  <span className="truncate">{p.name}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </Card>
                  ),
                },
              ]
            : []),
          ...(showOdds
            ? [
                {
                  id: "cotes",
                  label: "Cotes",
                  content: (
                    <Card>
                      <CardHeader title="Cotes" hint={m.odds[0] ? <Provenance source={m.odds[0].isDemo ? m.odds[0].bookmaker : "The Odds API · meilleure cote"} fetchedAt={m.odds[0].fetchedAt} isDemo={m.odds[0].isDemo} /> : undefined} />
                      <div className="p-4 sm:p-5">
                        {m.odds.length === 0 ? (
                          <EmptyState icon={<CircleDot className="size-4" />} title="Cotes pas encore publiées">Les bookmakers n&apos;ont pas encore ouvert ce match ; elles apparaîtront automatiquement.</EmptyState>
                        ) : (
                          <OddsPicker
                            matchId={m.id}
                            matchLabel={`${m.homeTeam.name} – ${m.awayTeam.name}`}
                            competition={m.competition.name}
                            quotes={m.odds.filter((o) => o.market === "1X2" || o.market === "Plus/Moins 2,5").map((o) => ({ id: o.id, market: o.market, selection: o.selection, price: o.price, bookmaker: o.bookmaker, avgPrice: o.avgPrice, winamax: o.winamax }))}
                            disabled={m.status !== "SCHEDULED" || m.kickoff < now}
                          />
                        )}
                      </div>
                    </Card>
                  ),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}

function TeamBlock({ name, short, crest }: { name: string; short: string; crest: string | null }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-2 text-center">
      <TeamCrest src={crest} short={short} name={name} size="xl" className="drop-shadow-[0_8px_18px_rgba(0,0,0,0.55)]" />
      <span className="line-clamp-2 text-[15px] font-semibold leading-tight">{name}</span>
    </div>
  );
}

function StatBar({ label, home, away, unit, colors }: { label: string; home: number; away: number; unit: string | null; colors: { home: string; away: string } }) {
  const total = home + away || 1;
  const hp = (home / total) * 100;
  const fmt = (v: number) => `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(v)}${unit ?? ""}`;
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className={cn("data font-medium", home > away ? "text-ink" : "text-ink-2")}>{fmt(home)}</span>
        <span className="text-ink-3">{label}</span>
        <span className={cn("data font-medium", away > home ? "text-ink" : "text-ink-2")}>{fmt(away)}</span>
      </div>
      <div className="flex h-1.5 gap-0.5">
        <div className="flex flex-1 justify-end overflow-hidden rounded-l-full bg-surface-3">
          <div className="h-full rounded-l-full" style={{ width: `${hp}%`, background: home >= away ? colors.home : "var(--color-line-strong)" }} />
        </div>
        <div className="flex-1 overflow-hidden rounded-r-full bg-surface-3">
          <div className="h-full rounded-r-full" style={{ width: `${100 - hp}%`, background: away >= home ? colors.away : "var(--color-line-strong)" }} />
        </div>
      </div>
    </div>
  );
}

function EventIcon({ type }: { type: string }) {
  if (type === "GOAL") return <CircleDot className="size-4 shrink-0 text-pos" aria-label="But" />;
  if (type === "YELLOW") return <Square className="size-3.5 shrink-0 fill-warn text-warn" aria-label="Carton jaune" />;
  if (type === "RED") return <Square className="size-3.5 shrink-0 fill-neg text-neg" aria-label="Carton rouge" />;
  if (type === "SUB") return <Repeat2 className="size-4 shrink-0 text-ink-3" aria-label="Remplacement" />;
  return <CircleDot className="size-4 shrink-0 text-ink-3" />;
}
