import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { LiveRefresher } from "@/features/live/live-refresher";
import { liveLabel, liveSignature } from "@/features/live/labels";
import { CircleDot, Repeat2, Square } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge, DemoBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Provenance } from "@/components/ui/provenance";
import { FadeIn } from "@/components/ui/fade-in";
import { STATUS_LABEL } from "@/features/matches/match-row";
import { OddsPicker } from "@/features/matches/odds-picker";
import { cn } from "@/lib/cn";
import { getMatch, getMatchContext } from "@/server/services/matches";
import { ensureMatchOdds } from "@/server/data-sources/auto-refresh";
import { headToHead } from "@/server/services/match-facts";
import { BackButton } from "@/components/layout/back-button";
import { HeadToHead } from "@/features/matches/match-context";
import { FlipScore } from "@/components/ui/flip-score";
import { FlyingCrest, MatchPageSkeleton } from "@/features/matches/crest-flight";
import { Reveal } from "@/components/ui/reveal";
import { getMatchInsights } from "@/server/services/match-insights";
import { displayColors, luminance } from "@/features/matches/crest-colors";
import { MatchTabs } from "@/features/matches/match-tabs";
import { ScenarioCard } from "@/features/matches/match-overview";
import { LabAdviceCard } from "@/features/matches/lab-advice-card";
import { SeriesCard } from "@/features/matches/series-card";
import { FaceOff } from "@/features/matches/face-off";
import { DuoBackdrop } from "@/features/matches/duo-backdrop";
import { PlayersCard } from "@/features/matches/players-card";
import { MatchSummary } from "@/features/matches/match-summary";
import { GoalLines, MatchStatsCard, MiniStandings, OddsStrip, RecentForm } from "@/features/matches/match-cards";

export default function MatchPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <>
      <Reveal fallback={<MatchPageSkeleton />}>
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
  // lectures indépendantes : en même temps plutôt qu'à la suite
  const [h2h, ctx, ins] = await Promise.all([
    headToHead(m.id).catch(() => []),
    getMatchContext({ id: m.id, competitionId: m.competitionId, homeTeamId: m.homeTeamId, awayTeamId: m.awayTeamId, kickoff: m.kickoff, source: m.source }),
    getMatchInsights(m),
  ]);
  const showOdds = m.odds.length > 0 || (m.status === "SCHEDULED" && m.kickoff > now);
  const colors = displayColors(ins.colors.home, ins.colors.away);
  const teamOf = (t: typeof m.homeTeam, color: string) => ({ name: t.name, shortName: t.shortName, crestUrl: t.crestUrl, color });
  const homeT = teamOf(m.homeTeam, colors.home);
  const awayT = teamOf(m.awayTeam, colors.away);
  const goals = hasScore ? m.events.filter((e) => e.type === "GOAL" && e.player) : [];
  const best = (sel: string) => m.odds.find((o) => o.market === "1X2" && o.selection === sel)?.price;
  const odds1x2 = { "1": best("1"), X: best("X"), "2": best("2") };
  const standingsCard = (
    <MiniStandings
      competition={m.competition.name}
      competitionId={m.competitionId}
      rows={[
        { team: homeT, s: ctx.home },
        { team: awayT, s: ctx.away },
      ]}
    />
  );

  // couleur de l'équipe favorite (cotes) : onglet choisi ; texte sombre ou clair selon la couleur
  const favSide = odds1x2["1"] && odds1x2["2"] && odds1x2["2"] < odds1x2["1"] ? "away" : "home";
  const favColor = colors[favSide];
  const tabAccent = { bg: favColor, fg: luminance(favColor) > 0.45 ? "#0a0a0b" : "#ffffff" };

  return (
    <div className="relative space-y-4 lg:space-y-5">
      {/* les couleurs des deux clubs descendent derrière les onglets, puis se fondent dans la page */}
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-x-4 -top-5 -z-10 h-[620px] sm:inset-x-0 sm:top-0 sm:rounded-3xl"
        style={{
          background: `linear-gradient(115deg, color-mix(in oklab, ${colors.home} 30%, transparent) 0%, color-mix(in oklab, ${colors.home} 14%, transparent) 46%, color-mix(in oklab, ${colors.away} 14%, transparent) 54%, color-mix(in oklab, ${colors.away} 30%, transparent) 100%)`,
          maskImage: "linear-gradient(180deg, black 0%, rgb(0 0 0 / 0.6) 45%, transparent 100%)",
          WebkitMaskImage: "linear-gradient(180deg, black 0%, rgb(0 0 0 / 0.6) 45%, transparent 100%)",
        }}
      />
      <FadeIn>
        {/* en-tête « maillot » : diagonale aux couleurs des deux clubs, pleine largeur sur téléphone */}
        <header data-flash className="relative -mx-4 -mt-5 overflow-hidden sm:mx-0 sm:mt-0 sm:rounded-3xl sm:border sm:border-line">
          <DuoBackdrop home={colors.home} away={colors.away} />
          <div className="relative flex items-center justify-between gap-2 px-4 pt-3 sm:px-5">
            <BackButton fallback="/matches" label="Retour" className="size-9" />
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
          <div className={cn("relative grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 pt-7 sm:px-8", goals.length ? "pb-4" : "pb-9")}>
            <TeamBlock matchId={m.id} side="h" id={m.homeTeamId} name={m.homeTeam.name} short={m.homeTeam.shortName} crest={m.homeTeam.crestUrl} rank={rankLabel(ctx.home)} />
            <div className="text-center">
              {hasScore ? (
                <p className={cn("figure text-5xl font-semibold tracking-tight", isLive && "text-accent")}>
                  <FlipScore value={m.homeScore} />
                  <span className="mx-2 text-ink/50">–</span>
                  <FlipScore value={m.awayScore} />
                </p>
              ) : (
                <p className="figure text-5xl">{new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).format(m.kickoff)}</p>
              )}
              {isLive && <p className="data mt-1 text-[13px] font-semibold text-neg"><span className="mr-1 inline-block size-1.5 animate-pulse rounded-full bg-neg align-middle" />{liveLabel(m)}</p>}
              <p className="mt-1 text-xs text-ink/75">{new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Paris" }).format(m.kickoff)}</p>
              {m.htHome != null && m.htAway != null && (finished || isLive) && <p className="data mt-0.5 text-[11px] text-ink/70">MT {m.htHome}–{m.htAway}</p>}
              {watch && <LiveRefresher matchId={m.id} signature={liveSignature(m)} />}
            </div>
            <TeamBlock matchId={m.id} side="a" id={m.awayTeamId} name={m.awayTeam.name} short={m.awayTeam.shortName} crest={m.awayTeam.crestUrl} rank={rankLabel(ctx.away)} />
          </div>
          <GoalLines goals={goals.map((g) => ({ side: g.side, minute: g.minute, player: g.player!, detail: g.detail }))} />
          <div className="relative flex items-center justify-between gap-3 px-4 pb-3 sm:px-5">
            <Provenance source={m.source.toUpperCase()} fetchedAt={m.fetchedAt} isDemo={m.isDemo} />
          </div>
        </header>
      </FadeIn>

      <MatchTabs
        accent={tabAccent}
        tabs={[
          {
            id: "apercu",
            label: "Aperçu",
            content: (
              <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2 lg:gap-5">
                <div className="lg:col-span-2">
                  <LabAdviceCard
                    match={{ id: m.id, label: `${m.homeTeam.name} – ${m.awayTeam.name}`, competition: m.competition.name, kickoff: m.kickoff, status: m.status }}
                    home={homeT}
                    away={awayT}
                    now={now}
                  />
                </div>
                <div className="lg:col-span-2">
                  <OddsStrip odds={odds1x2} probs={ins.scenario?.outcome ?? null} source={ins.scenario?.source ?? null} live={isLive} />
                </div>
                <div className="lg:col-span-2">
                  <MatchSummary
                    home={homeT}
                    away={awayT}
                    games={{ home: ins.home.games, away: ins.away.games }}
                    players={{ home: ins.home.players.map((p) => ({ name: p.profile.name, games: p.games })), away: ins.away.players.map((p) => ({ name: p.profile.name, games: p.games })) }}
                    expectedGoals={m.status === "SCHEDULED" ? (ins.scenario?.expectedGoals ?? null) : null}
                    pick={ins.picks[0] ? { pick: ins.picks[0].pick, probability: ins.picks[0].probability, odds: ins.picks[0].odds, value: ins.picks[0].value, expectedValue: ins.picks[0].expectedValue } : null}
                  />
                  <p className="mb-1 mt-8 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-3">Scénario</p>
                </div>
                {ins.scenario && <ScenarioCard s={ins.scenario} home={homeT} away={awayT} colors={colors} />}
              </div>
            ),
          },
          {
            id: "stats",
            label: "Stats",
            content: (
              <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2 lg:gap-5">
                {m.stats.length > 0 && <MatchStatsCard stats={m.stats} home={homeT} away={awayT} />}
                {standingsCard}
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
                {m.stats.length === 0 && m.events.length === 0 && (
                  <p className="text-sm text-ink-3 lg:col-span-2">Les statistiques du match arrivent au coup d&apos;envoi.</p>
                )}
              </div>
            ),
          },
          {
            id: "forme",
            label: "Forme",
            content: (
              <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2 lg:gap-5">
                <RecentForm home={{ team: homeT, games: ins.home.games }} away={{ team: awayT, games: ins.away.games }} />
                <div className="lg:col-span-2">
                  <SeriesCard home={homeT} away={awayT} data={{ home: ins.home, away: ins.away }} />
                </div>
                <HeadToHead h2h={h2h} home={{ ...m.homeTeam, color: colors.home }} away={{ ...m.awayTeam, color: colors.away }} />
                <div className="lg:col-span-2">
                  <FaceOff
                    home={homeT}
                    away={awayT}
                    games={{ home: ins.home.games, away: ins.away.games }}
                    players={{ home: ins.home.players.map((p) => p.profile), away: ins.away.players.map((p) => p.profile) }}
                    averages={ins.averages}
                  />
                </div>
              </div>
            ),
          },
          ...(m.status !== "FINISHED"
            ? [{ id: "joueurs", label: "Joueurs", content: <PlayersCard home={homeT} away={awayT} players={ins.players} /> }]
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

/** « 3e · 41 pts » sous le nom d'une équipe classée. */
function rankLabel(s: { position: number; points: number } | null) {
  return s ? `${s.position}${s.position === 1 ? "er" : "e"} · ${s.points} pts` : null;
}

function TeamBlock({ matchId, side, id, name, short, crest, rank }: { matchId: string; side: "h" | "a"; id: string; name: string; short: string; crest: string | null; rank: string | null }) {
  return (
    <Link href={`/classement/club/${encodeURIComponent(id)}`} className="flex min-w-0 flex-col items-center gap-2 text-center">
      <FlyingCrest matchId={matchId} side={side} crest={{ src: crest, short, name }} size="xl" className="drop-shadow-[0_8px_18px_rgba(0,0,0,0.55)]" />
      <span className="line-clamp-2 text-[15px] font-semibold leading-tight">{name}</span>
      {rank && <span className="data -mt-1 text-[11px] text-ink/65">{rank}</span>}
    </Link>
  );
}

function EventIcon({ type }: { type: string }) {
  if (type === "GOAL") return <CircleDot className="size-4 shrink-0 text-pos" aria-label="But" />;
  if (type === "YELLOW") return <Square className="size-3.5 shrink-0 fill-warn text-warn" aria-label="Carton jaune" />;
  if (type === "RED") return <Square className="size-3.5 shrink-0 fill-neg text-neg" aria-label="Carton rouge" />;
  if (type === "SUB") return <Repeat2 className="size-4 shrink-0 text-ink-3" aria-label="Remplacement" />;
  return <CircleDot className="size-4 shrink-0 text-ink-3" />;
}
