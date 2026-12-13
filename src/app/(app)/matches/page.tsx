import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { CalendarDays, Search, SearchX } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Provenance } from "@/components/ui/provenance";
import { FadeIn } from "@/components/ui/fade-in";
import { MatchRow } from "@/features/matches/match-row";
import { SyncButton } from "@/features/matches/sync-button";
import { formatDay } from "@/lib/format";
import { cn } from "@/lib/cn";
import { getDataFreshness, listCompetitions, listMatches, parisDay } from "@/server/services/matches";

export const metadata = { title: "Match Center" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default function MatchesPage({ searchParams }: { searchParams: SP }) {
  return (
    <>
      <PageHeader eyebrow="Calendrier & résultats" title="Match Center" />
      <Suspense fallback={<MatchesSkeleton />}>
        <MatchesContent searchParams={searchParams} />
      </Suspense>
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
  // Par défaut : aujourd'hui. "all" = toutes les dates.
  const day = dayParam === "all" ? undefined : isDay(dayParam) ?? (q ? undefined : today);

  const [matches, competitions, freshness] = await Promise.all([
    listMatches({ q, competition, day }),
    listCompetitions(),
    getDataFreshness(),
  ]);

  const href = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { q, competition, day: dayParam, ...patch };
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
        <SyncButton />
      </div>

      <form action="/matches" className="relative" role="search">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
        <input name="q" defaultValue={q} placeholder="Rechercher une équipe…" className="field pl-9" autoComplete="off" enterKeyHint="search" />
        {competition && <input type="hidden" name="competition" value={competition} />}
        {q && <input type="hidden" name="day" value="all" />}
      </form>

      {/* Compétitions */}
      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <Chip href={href({ competition: undefined })} active={!competition}>Toutes</Chip>
        {competitions.map((c) => (
          <Chip key={c.id} href={href({ competition: c.id })} active={competition === c.id}>{c.name}</Chip>
        ))}
      </div>

      {/* Dates */}
      <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <DayChip href={href({ day: "all" })} active={!day} top="Toutes" bottom="dates" />
        {days.map((d) => {
          const date = new Date(`${d}T12:00:00Z`);
          const [wd, dd] = formatDay(date).split(" ");
          return <DayChip key={d} href={href({ day: d })} active={day === d} top={d === today ? "Auj." : wd.replace(".", "")} bottom={dd} today={d === today} />;
        })}
      </div>

      {orderedGroups.length === 0 ? (
        <EmptyState icon={q ? <SearchX className="size-4" /> : <CalendarDays className="size-4" />} title={q ? `Aucun résultat pour « ${q} »` : "Aucun match pour ces filtres"}>
          Essayez une autre date ou une autre compétition.
        </EmptyState>
      ) : (
        orderedGroups.map(([d, list], gi) => (
          <FadeIn key={d} index={gi}>
            <Card className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-line bg-surface-2/50 px-4 py-2 sm:px-5">
                <p className="text-xs font-medium capitalize text-ink-2">{d === today ? "Aujourd'hui" : formatDay(new Date(`${d}T12:00:00Z`))}</p>
                <p className="text-[11px] text-ink-3">{list.length} match{list.length > 1 ? "s" : ""}</p>
              </div>
              <div className="divide-y divide-line">
                {list.map((m) => (
                  <div key={m.id}>
                    <p className="px-4 pt-2.5 text-[11px] text-ink-3 sm:px-5">{m.competition.name}{m.round ? ` · ${m.round}` : ""}</p>
                    <MatchRow match={m} now={now} />
                  </div>
                ))}
              </div>
            </Card>
          </FadeIn>
        ))
      )}
    </div>
  );
}

function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      className={cn(
        "shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
        active ? "border-accent bg-accent text-bg" : "border-line-strong text-ink-2 hover:text-ink",
      )}
    >
      {children}
    </Link>
  );
}

function DayChip({ href, active, top, bottom, today }: { href: string; active: boolean; top: string; bottom: string; today?: boolean }) {
  return (
    <Link
      href={href}
      scroll={false}
      className={cn(
        "flex w-[52px] shrink-0 flex-col items-center rounded-xl border py-1.5 transition-colors",
        active ? "border-line-strong bg-surface-3 text-ink" : "border-transparent text-ink-3 hover:text-ink-2",
      )}
    >
      <span className={cn("text-[10px] uppercase tracking-wide", today && !active && "text-accent")}>{top}</span>
      <span className="tabular text-sm font-semibold">{bottom}</span>
    </Link>
  );
}
