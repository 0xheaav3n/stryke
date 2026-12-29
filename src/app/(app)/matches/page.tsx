import Link from "next/link";
import { connection } from "next/server";
import { CalendarDays, Search, SearchX, Star } from "lucide-react";
import { getFavorites } from "@/server/services/favorites";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Provenance } from "@/components/ui/provenance";
import { FadeIn } from "@/components/ui/fade-in";
import { MatchRow } from "@/features/matches/match-row";
import { formatDay } from "@/lib/format";
import { cn } from "@/lib/cn";
import { getDataFreshness, listCompetitions, listMatches, parisDay } from "@/server/services/matches";
import { Reveal } from "@/components/ui/reveal";
import { matchGlance } from "@/server/services/glance";
import { LeaguePicker } from "@/features/matches/league-picker";
import { leagueInfo } from "@/features/matches/league-logos";

const pick = (i: { code: string; logo: string | null; dark: boolean }) => ({ code: i.code, logo: i.logo, dark: i.dark });
import { sortCompetitions } from "@/features/standings/logic";
import { db } from "@/server/db";

export const metadata = { title: "Match Center" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default function MatchesPage({ searchParams }: { searchParams: SP }) {
  return (
    <>
      <PageHeader title="Matchs" />
      <Reveal fallback={<MatchesSkeleton />}>
        <MatchesContent searchParams={searchParams} />
      </Reveal>
    </>
  );
}

function MatchesSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-11" />
      <Skeleton className="h-9" />
      <Skeleton className="h-14" />
      <Skeleton className="h-72" />
    </div>
  );
}

const str = (v: string | string[] | undefined) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 60) : undefined);
const isDay = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

async function MatchesContent({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const now = new Date();
  const today = parisDay(now);
  const q = str(sp.q);
  const competition = str(sp.competition);
  const dayParam = str(sp.day);
  // filtre : tout, à venir, en direct, avec prono du Lab (« prono=1 » : anciens liens)
  const filter = sp.f === "upcoming" || sp.f === "live" || sp.f === "prono" ? sp.f : sp.prono === "1" ? "prono" : undefined;
  const withPick = filter === "prono";
  // Par défaut : aujourd'hui. "all" = toutes les dates.
  const day = dayParam === "all" ? undefined : isDay(dayParam) ?? (q ? undefined : today);

  const [dayAll, competitions, freshness, favs] = await Promise.all([
    listMatches({ q, day }),
    listCompetitions(),
    getDataFreshness(),
    getFavorites(),
  ]);
  const favMatch = (m: { homeTeamId: string; awayTeamId: string }) => favs.teams.has(m.homeTeamId) || favs.teams.has(m.awayTeamId);
  // logos : nombre de matchs du jour par compétition ; la liste n'affiche que la compétition choisie
  const counts = new Map<string, number>();
  for (const m of dayAll) counts.set(m.competitionId, (counts.get(m.competitionId) ?? 0) + 1);
  const all = competition ? dayAll.filter((m) => m.competitionId === competition) : dayAll;
  const glance = await matchGlance(all);
  const selected = competitions.find((c) => c.id === competition) ?? null;
  // compétition choisie sans match ce jour-là : prochain jour où elle joue
  const nextDay =
    selected && day && all.length === 0
      ? await db.match
          .findFirst({ where: { competitionId: selected.id, kickoff: { gt: new Date(`${day}T23:00:00Z`) } }, orderBy: { kickoff: "asc" }, select: { kickoff: true } })
          .then((m) => (m ? parisDay(m.kickoff) : null))
      : null;
  const isUpcoming = (m: (typeof all)[number]) => m.status === "SCHEDULED" && m.kickoff > now;
  const filterCounts = {
    all: all.length,
    upcoming: all.filter(isUpcoming).length,
    live: all.filter((m) => m.status === "LIVE").length,
    prono: all.filter((m) => glance[m.id]?.pick).length,
  };
  const matches =
    filter === "prono" ? all.filter((m) => glance[m.id]?.pick) : filter === "upcoming" ? all.filter(isUpcoming) : filter === "live" ? all.filter((m) => m.status === "LIVE") : all;

  const href = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { q, competition, day: dayParam, f: filter, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/matches?${s}` : "/matches";
  };

  const days = Array.from({ length: 14 }, (_, i) => parisDay(new Date(now.getTime() + (i - 3) * 86400_000)));

  const groups = new Map<string, typeof matches>();
  for (const m of matches) {
    const k = parisDay(m.kickoff);
    groups.set(k, [...(groups.get(k) ?? []), m]);
  }
  const orderedGroups = [...groups.entries()].sort(([a], [b]) => (day || q ? a.localeCompare(b) : a.localeCompare(b)));

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Provenance source={freshness.provider.name} fetchedAt={freshness.lastSync?.finishedAt ?? null} isDemo={freshness.provider.isFictional} />
      </div>

      <div className="flex gap-2">
      <form action="/matches" className="relative min-w-0 flex-1" role="search">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
        <input name="q" defaultValue={q} placeholder="Rechercher une équipe…" className="field pl-9" autoComplete="off" enterKeyHint="search" />
        {competition && <input type="hidden" name="competition" value={competition} />}
        {q && <input type="hidden" name="day" value="all" />}
      </form>
        <LeaguePicker
          active={competition ?? null}
          all={{ href: href({ competition: undefined }), count: day ? dayAll.length : undefined }}
          items={sortCompetitions(competitions).map((c) => ({ id: c.id, name: c.name, ...pick(leagueInfo(c)), href: href({ competition: c.id }), count: day ? (counts.get(c.id) ?? 0) : undefined }))}
        />
      </div>

      {/* Dates : pastilles jour / numéro */}
      <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {days.map((d) => {
          const date = new Date(`${d}T12:00:00Z`);
          const wd = new Intl.DateTimeFormat("fr-FR", { weekday: "short", timeZone: "Europe/Paris" }).format(date);
          const active = day === d;
          return (
            <Link
              key={d}
              href={href({ day: d })}
              scroll={false}
              aria-current={active ? "date" : undefined}
              className={cn("flex w-[52px] shrink-0 flex-col items-center rounded-2xl py-1.5 transition-colors", active ? "bg-ink text-bg" : "bg-surface text-ink-3 hover:text-ink")}
            >
              <span className="text-[11px] leading-tight">{d === today ? "auj." : wd}</span>
              <span className={cn("figure text-[17px] font-semibold leading-tight", !active && "text-ink-2")}>{Number(d.slice(8))}</span>
            </Link>
          );
        })}
        <Link
          href={href({ day: "all" })}
          scroll={false}
          className={cn("flex shrink-0 items-center rounded-2xl px-3 text-[12px] font-medium transition-colors", !day ? "bg-ink text-bg" : "bg-surface text-ink-3 hover:text-ink")}
        >
          Toutes dates
        </Link>
      </div>

      {/* Filtres, avec le nombre de matchs de chacun */}
      <div className="flex rounded-2xl border border-line bg-surface p-[3px] text-[12.5px] font-semibold" role="tablist" aria-label="Filtrer les matchs">
        {(
          [
            [undefined, "Tout", filterCounts.all],
            ["upcoming", "À venir", filterCounts.upcoming],
            ["live", "Direct", filterCounts.live],
            ["prono", "Prono", filterCounts.prono],
          ] as const
        ).map(([f, label, n]) => {
          const active = filter === f;
          return (
            <Link
              key={label}
              href={href({ f, prono: undefined })}
              scroll={false}
              role="tab"
              aria-selected={active}
              className={cn("flex flex-1 items-center justify-center gap-1.5 rounded-[13px] py-2 transition-colors", active ? "bg-surface-3 text-ink" : "text-ink-3 hover:text-ink")}
            >
              {label}
              {f === "live" && n > 0 ? (
                <span className="data rounded-full bg-neg px-1.5 text-[10px] leading-4 text-white">{n}</span>
              ) : (
                <span className={cn("data text-[11px] font-medium", active ? "text-ink-2" : "text-ink-3")}>{n}</span>
              )}
            </Link>
          );
        })}
      </div>
      {selected && (
        <Link href={`/classement?c=${encodeURIComponent(selected.id)}`} className="inline-block px-1 text-[13px] font-medium text-accent">
          Classement {selected.name} ›
        </Link>
      )}

      {orderedGroups.length === 0 ? (
        <EmptyState icon={q ? <SearchX className="size-4" /> : <CalendarDays className="size-4" />} title={q ? `Aucun résultat pour « ${q} »` : withPick ? "Pas encore de prono du Lab ce jour-là" : filter === "live" ? "Aucun match en direct" : filter === "upcoming" ? "Plus de match à venir ce jour-là" : selected ? `Pas de match de ${selected.name} ce jour-là` : "Aucun match pour ces filtres"}>
          {withPick ? (
            "Le Lab analyse chaque match à venir : ses pronos apparaissent ici."
          ) : selected && nextDay ? (
            <Link href={href({ day: nextDay })} scroll={false} className="font-medium text-accent">
              Prochains matchs de {selected.name} : {formatDay(new Date(`${nextDay}T12:00:00Z`))} ›
            </Link>
          ) : (
            "Essayez une autre date ou une autre compétition."
          )}
        </EmptyState>
      ) : (
        orderedGroups.map(([d, list], gi) => {
          // dans un jour : un bloc par compétition
          // mes équipes, puis mes ligues, en premier
          const byComp = new Map<string, typeof list>();
          for (const m of list) byComp.set(m.competition.name, [...(byComp.get(m.competition.name) ?? []), m]);
          const rank = (rows: typeof list) => (rows.some(favMatch) ? 0 : favs.competitions.has(rows[0]!.competitionId) ? 1 : 2);
          const blocks = [...byComp.entries()].map(([c, rows]) => [c, [...rows].sort((a, b) => Number(!favMatch(a)) - Number(!favMatch(b)))] as const).sort((a, b) => rank(a[1]) - rank(b[1]));
          return (
            <FadeIn key={d} index={gi} className="space-y-2">
              {orderedGroups.length > 1 && <p className="px-1 pt-2 text-sm font-semibold capitalize">{d === today ? "Aujourd'hui" : formatDay(new Date(`${d}T12:00:00Z`))}</p>}
              {blocks.map(([comp, rows]) => (
                <section key={comp}>
                  {!selected && <LeagueHeader competition={rows[0]!.competition} count={rows.length} followed={rank(rows) < 2} />}
                  <Card className="overflow-hidden">
                    <div className="divide-y divide-line">
                      {rows.map((m) => <MatchRow key={m.id} match={m} now={now} glance={glance[m.id]} />)}
                    </div>
                  </Card>
                </section>
              ))}
            </FadeIn>
          );
        })
      )}
    </div>
  );
}

function LeagueHeader({ competition, count, followed }: { competition: { id: string; name: string }; count: number; followed: boolean }) {
  const info = leagueInfo(competition);
  return (
    <div className="mb-2 mt-3 flex items-center gap-2.5 px-1">
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-white">
        {info.logo ? (
          // eslint-disable-next-line @next/next/no-img-element -- logo distant, petit
          <img src={info.logo} alt="" className="size-5 object-contain" />
        ) : (
          <span className="text-[8px] font-black text-[#111]">{info.code}</span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 truncate text-sm font-semibold">
          {competition.name}
          {followed && <Star className="size-3 shrink-0 fill-warn text-warn" aria-label="Suivie" />}
        </span>
      </span>
      <span className="data text-xs text-ink-3">
        {count} match{count > 1 ? "s" : ""}
      </span>
    </div>
  );
}
