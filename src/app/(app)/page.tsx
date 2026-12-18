import { connection } from "next/server";
import { PageSkeleton } from "@/components/ui/skeleton";
import { getHome } from "@/server/services/home";
import { getLiveBoard } from "@/server/services/live";
import { FeaturedHero } from "@/features/home/featured-hero";
import { TodayBoard } from "@/features/home/today-board";
import { BilanCard, MyTracking } from "@/features/home/my-tracking";
import { Reveal } from "@/components/ui/reveal";

export default function HomePage() {
  return (
    <Reveal fallback={<PageSkeleton />}>
      <HomeContent />
    </Reveal>
  );
}

async function HomeContent() {
  await connection();
  const [home, live] = await Promise.all([getHome(), getLiveBoard()]);
  return (
    <div className="space-y-4 lg:space-y-5">
      <BilanCard home={home} />
      <FeaturedHero m={home.featured} />
      <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr] lg:gap-5">
        <section className="space-y-2">
          <h2 className="px-1 text-sm font-semibold">Matchs du jour</h2>
          <TodayBoard initial={live} />
        </section>
        <section className="space-y-2">
          <h2 className="px-1 text-sm font-semibold">Mon suivi</h2>
          <MyTracking home={home} />
        </section>
      </div>
    </div>
  );
}
