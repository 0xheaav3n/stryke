import Link from "next/link";
import { connection } from "next/server";
import { PageSkeleton } from "@/components/ui/skeleton";
import { getHome } from "@/server/services/home";
import { getLiveBoard } from "@/server/services/live";
import { matchGlance } from "@/server/services/glance";
import { teamColors } from "@/server/services/team-colors";
import { displayColors } from "@/features/matches/crest-colors";
import { FeaturedHero } from "@/features/home/featured-hero";
import { TodayBoard } from "@/features/home/today-board";
import { BilanCard, CapitalCard, MyTracking } from "@/features/home/my-tracking";
import { Reveal } from "@/components/ui/reveal";
import { getStories } from "@/server/services/stories";
import { MatchStories } from "@/features/home/match-stories";
import { parisDay } from "@/server/services/matches";
import { APP_TIMEZONE } from "@/lib/config";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { LabAdviceCard } from "@/features/home/lab-advice";
import { LabDayReview } from "@/features/home/lab-day-review";
import { getDayReview } from "@/server/services/day-review";
import { MyTeams } from "@/features/home/my-teams";
import { WeekTeaser } from "@/features/week/week-teaser";
import { LiveBetsCard } from "@/features/home/live-bets-card";
import { getLiveBets, getRecentSettled } from "@/server/services/live-bets";
import { DayKpis } from "@/features/home/day-kpis";
import { SettledCelebration } from "@/features/home/settled-celebration";

export default function HomePage() {
  return (
    <Reveal fallback={<PageSkeleton />}>
      <HomeContent />
    </Reveal>
  );
}

async function HomeContent() {
  await connection();
  const now = new Date();
  const [home, live, stories, liveBets, settled] = await Promise.all([getHome(now), getLiveBoard(), getStories(now), getLiveBets().catch(() => []), getRecentSettled(now).catch(() => [])]);
  const f = home.featured;
  const [glance, palette] = await Promise.all([
    matchGlance([...live.matches.map((m) => ({ id: m.id, homeTeam: { name: m.home.name }, awayTeam: { name: m.away.name } })), ...(f ? [f] : [])]),
    f ? teamColors([f.homeTeam, f.awayTeam]).catch(() => ({}) as Record<string, string[]>) : Promise.resolve({} as Record<string, string[]>),
  ]);
  const colors = f ? displayColors(palette[f.homeTeam.id] ?? [], palette[f.awayTeam.id] ?? []) : { home: "#9aa0a6", away: "#5f6368" };
  const n = live.matches.length;
  const picks = live.matches.filter((m) => glance[m.id]?.pick).length;
  // pronos du Lab du jour (ceux des stories) : passés sur réglés
  const labPicks = stories.stories.filter((s) => s.pick);
  const settledPicks = labPicks.filter((s) => s.pick!.result === "WON" || s.pick!.result === "LOST");
  const lab = { won: settledPicks.filter((s) => s.pick!.result === "WON").length, settled: settledPicks.length, total: labPicks.length };
  const date = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: APP_TIMEZONE }).format(now);

  return (
    <div className="space-y-5">
      <header className="relative">
        <div aria-hidden className="pointer-events-none absolute -inset-x-10 -top-24 h-60 bg-[radial-gradient(60%_70%_at_25%_10%,color-mix(in_oklab,var(--color-accent)_14%,transparent),transparent_70%)]" />
        <p className="relative text-[13px] font-medium text-ink-3 first-letter:uppercase">{date}</p>
        <h1 className="relative mt-0.5 text-[30px] font-bold leading-none tracking-[-0.045em]">
          Ton jour<span className="text-accent">.</span>
        </h1>
        <p className="relative mt-1.5 text-[13px] font-medium text-accent">
          {n ? `${n} match${n > 1 ? "s" : ""} aujourd'hui · ${picks} prono${picks > 1 ? "s" : ""} du Lab` : "Jour de repos."}
        </p>
      </header>
      <MatchStories stories={stories.stories} trio={stories.trio} today={parisDay(now)} now={now.toISOString()} />
      <DayKpis capital={home.summary.currentCapital} week={home.week} currency={home.currency} pending={home.pending.length} live={liveBets.length} lab={lab} />
      <BilanCard home={home} />
      <LiveBetsCard bets={liveBets} />
      <Suspense fallback={null}>
        <WeekTeaser now={now} />
      </Suspense>
      <SettledCelebration bets={settled} />
      <Suspense fallback={<Skeleton className="h-56 rounded-3xl" />}>
        <LabOrReview now={now} />
      </Suspense>
      <Suspense fallback={null}>
        <MyTeams now={now} />
      </Suspense>
      <FeaturedHero m={f} colors={colors} glance={f ? glance[f.id] : undefined} now={now} />
      {n > 0 && (
      <section className="space-y-2.5">
        <h2 className="flex items-baseline justify-between px-1 text-[17px] font-semibold tracking-tight">
          Aujourd&apos;hui
          <Link href="/matches" className="text-[13px] font-normal text-ink-3 hover:text-ink">Tout voir ›</Link>
        </h2>
        <TodayBoard initial={live} glance={glance} />
      </section>
      )}
      <div className="grid gap-4 lg:grid-cols-2 lg:gap-5">
        <CapitalCard home={home} />
        <section className="space-y-2.5">
          <h2 className="px-1 text-[17px] font-semibold tracking-tight">Mon suivi</h2>
          <MyTracking home={home} />
        </section>
      </div>
    </div>
  );
}

/** Du dernier match du jour jusqu'au billet de midi : le bilan du Lab ; sinon, l'avis du Lab. */
async function LabOrReview({ now }: { now: Date }) {
  const review = await getDayReview(now).catch(() => null);
  if (review?.complete) return <LabDayReview review={review} />;
  return <LabAdviceCard now={now} />;
}
