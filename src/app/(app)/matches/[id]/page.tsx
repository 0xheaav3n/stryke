import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { LiveRefresher } from "@/features/live/live-refresher";
import { liveLabel, liveSignature } from "@/features/live/labels";
import { ArrowLeft, BrainCircuit, CircleDot, Plus, Repeat2, Square } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge, DemoBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Provenance } from "@/components/ui/provenance";
import { FadeIn } from "@/components/ui/fade-in";
import { STATUS_LABEL } from "@/features/matches/match-row";
import { OddsPicker } from "@/features/matches/odds-picker";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import { getMatch, getMatchContext } from "@/server/services/matches";
import { ensureMatchOdds } from "@/server/data-sources/auto-refresh";
import { headToHead } from "@/server/services/match-facts";
import { MatchContext } from "@/features/matches/match-context";
import { MatchNews } from "@/features/news/match-news";
import { TeamCrest } from "@/components/ui/team-crest";

export default function MatchPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <>
      <Link href="/matches" className="mb-4 inline-flex items-center gap-1.5 text-sm text-ink-2 hover:text-ink">
        <ArrowLeft className="size-4" /> Match Center
      </Link>
      <Suspense
        fallback={
          <div className="space-y-4">
            <Skeleton className="h-48" />
            <Skeleton className="h-64" />
          </div>
        }
      >
        <MatchContent params={params} />
      </Suspense>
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

  return (
    <div className="space-y-4 lg:space-y-5">
      <FadeIn>
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5 sm:px-5">
            <p className="text-xs text-ink-2">{m.competition.name}{m.round ? ` · ${m.round}` : ""}</p>
            <div className="flex items-center gap-1.5">
              {m.isDemo && <DemoBadge />}
              <Badge tone={finished ? "neutral" : "accent"}>
                {isLive ? <><span className="inline-block size-1.5 animate-pulse rounded-full bg-accent" /> <span className="data">{liveLabel(m)}</span></> : staleLive ? "Fin non confirmée · dernier score connu" : kickedOffNoLive ? "Coup d'envoi · en attente de la source" : STATUS_LABEL[m.status]}
              </Badge>
            </div>
          </div>
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 py-6 sm:px-8">
            <TeamBlock name={m.homeTeam.name} short={m.homeTeam.shortName} crest={m.homeTeam.crestUrl} />
            <div className="text-center">
              {hasScore ? (
                <p className={cn("figure text-4xl font-semibold tracking-tight sm:text-5xl", isLive && "text-accent")}>
                  {m.homeScore}<span className="mx-2 text-ink-3">–</span>{m.awayScore}
                </p>
              ) : (
                <p className="tabular text-2xl font-semibold text-ink-2">vs</p>
              )}
              <p className="mt-1 text-xs text-ink-3">{formatDateTime(m.kickoff)}</p>
              {m.htHome != null && m.htAway != null && (finished || isLive) && <p className="data mt-0.5 text-[11px] text-ink-3">MT {m.htHome}–{m.htAway}</p>}
              {watch && <LiveRefresher matchId={m.id} signature={liveSignature(m)} />}
            </div>
            <TeamBlock name={m.awayTeam.name} short={m.awayTeam.shortName} crest={m.awayTeam.crestUrl} />
          </div>
          <div className="flex flex-col gap-3 border-t border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <Provenance source={m.source.toUpperCase()} fetchedAt={m.fetchedAt} isDemo={m.isDemo} />
            <div className="flex gap-2">
              <Link href={`/bankroll?match=${encodeURIComponent(m.id)}#nouveau-pari`} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-medium text-bg font-semibold sm:flex-none">
                <Plus className="size-3.5" /> Bulletin
              </Link>
              <Link href="/lab" className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-line-strong px-3 py-2 text-xs text-ink-2 hover:text-ink sm:flex-none">
                <BrainCircuit className="size-3.5" /> Lab
              </Link>
            </div>
          </div>
        </Card>
      </FadeIn>

      <FadeIn index={1}>
        <Suspense fallback={<Skeleton className="h-40" />}>
          <MatchNews matchId={m.id} homeId={m.homeTeamId} awayId={m.awayTeamId} />
        </Suspense>
      </FadeIn>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2 lg:gap-5">
        {m.stats.length > 0 && (
        <FadeIn index={1}>
          <Card className="h-full">
            <CardHeader title="Statistiques collectives" />
            <div className="space-y-4 p-4 sm:p-5">
              {m.stats.map((s) => <StatBar key={s.id} label={s.label} home={s.home} away={s.away} unit={s.unit} />)}
            </div>
          </Card>
        </FadeIn>
        )}

        {m.events.length > 0 && (
        <FadeIn index={2}>
          <Card className="h-full">
            <CardHeader title="Événements" />
            <div className="p-4 sm:p-5">
              {(
                <ol className="relative space-y-2.5">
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
              )}
            </div>
          </Card>
        </FadeIn>
        )}

        {m.lineups.length > 0 && (
        <FadeIn index={3}>
          <Card className="h-full">
            <CardHeader title="Compositions" />
            <div className="p-4 sm:p-5">
              {(
                <div className="grid grid-cols-2 gap-4">
                  {[{ team: m.homeTeam, list: home }, { team: m.awayTeam, list: away }].map(({ team, list }) => (
                    <div key={team.id}>
                      <p className="mb-2 truncate text-xs font-medium text-ink-2">{team.name}</p>
                      <ul className="space-y-1.5">
                        {list.map((p) => (
                          <li key={p.id} className={cn("flex items-center gap-2 text-xs", !p.starter && "text-ink-3")}>
                            <span className="tabular w-5 text-right text-ink-3">{p.number}</span>
                            <span className="w-6 text-[10px] text-ink-3">{p.position}</span>
                            <span className="truncate">{p.name}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>
        </FadeIn>
        )}

        {showOdds && (
        <FadeIn index={4}>
          <Card className="h-full">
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
        </FadeIn>
        )}

        <MatchContext ctx={ctx} h2h={h2h} home={m.homeTeam} away={m.awayTeam} competition={m.competition.name} />
      </div>
    </div>
  );
}

function TeamBlock({ name, short, crest }: { name: string; short: string; crest: string | null }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-2 text-center">
      <TeamCrest src={crest} short={short} name={name} size="lg" />
      <span className="line-clamp-2 text-sm font-medium leading-tight">{name}</span>
    </div>
  );
}

function StatBar({ label, home, away, unit }: { label: string; home: number; away: number; unit: string | null }) {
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
          <div className={cn("h-full rounded-l-full", home >= away ? "bg-ink" : "bg-ink-3")} style={{ width: `${hp}%` }} />
        </div>
        <div className="flex-1 overflow-hidden rounded-r-full bg-surface-3">
          <div className={cn("h-full rounded-r-full", away >= home ? "bg-ink" : "bg-ink-3")} style={{ width: `${100 - hp}%` }} />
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
