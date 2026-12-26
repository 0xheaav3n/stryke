import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { BackButton } from "@/components/layout/back-button";
import { WeekView } from "@/features/week/week-view";
import { ShareWeek } from "@/features/week/share-week";
import { lastWeekMonday, mondayOf } from "@/features/bankroll/week-report";
import { getWeekReport } from "@/server/services/week";

export const metadata = { title: "Bilan de la semaine" };

type SP = Promise<Record<string, string | string[] | undefined>>;
const shift = (monday: string, n: number) => {
  const d = new Date(`${monday}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n * 7);
  return d.toISOString().slice(0, 10);
};

export default function WeekPage({ searchParams }: { searchParams: SP }) {
  return (
    <>
      <PageHeader title="Bilan de la semaine" />
      <Suspense fallback={<Skeleton className="h-[30rem] rounded-3xl" />}>
        <WeekContent searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function WeekContent({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const now = new Date();
  const r = await getWeekReport(typeof sp.w === "string" ? sp.w : undefined, now);
  const current = mondayOf(now);
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <BackButton fallback="/bankroll" label="Retour" className="size-10" />
        <span className="flex-1" />
        <Link href={`/bankroll/semaine?w=${shift(r.monday, -1)}`} aria-label="Semaine précédente" className="grid size-10 place-items-center rounded-full border border-line text-ink-2">
          <ChevronLeft className="size-4" />
        </Link>
        {r.monday < current && (
          <Link href={`/bankroll/semaine?w=${shift(r.monday, 1)}`} aria-label="Semaine suivante" className="grid size-10 place-items-center rounded-full border border-line text-ink-2">
            <ChevronRight className="size-4" />
          </Link>
        )}
      </div>
      <WeekView r={r} />
      {r.me.n > 0 && <ShareWeek monday={r.monday} />}
      {r.monday === lastWeekMonday(now) || <p className="text-center text-xs text-ink-3">Le bilan complet arrive chaque lundi.</p>}
    </div>
  );
}
