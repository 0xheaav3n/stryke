import Link from "next/link";
import { CalendarCheck, ChevronRight } from "lucide-react";
import { getWeekReport } from "@/server/services/week";

const money = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(2).replace(".", ",")} €`;

/** Lundi et mardi, à l'accueil : le bilan de la semaine écoulée est prêt. */
export async function WeekTeaser({ now }: { now: Date }) {
  const dow = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "Europe/Paris" }).format(now);
  if (dow !== "Mon" && dow !== "Tue") return null;
  const r = await getWeekReport(undefined, now).catch(() => null);
  if (!r || r.me.n === 0) return null;
  return (
    <Link href="/bankroll/semaine" className="flex min-h-16 items-center gap-3 rounded-3xl border border-accent/30 bg-surface px-4 py-3">
      <CalendarCheck className="size-5 shrink-0 text-accent" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold">Ton bilan de la semaine est prêt</span>
        <span className="block text-xs text-ink-3">
          {r.me.won}/{r.me.n} paris gagnés · {money(r.me.profit)} · le Lab {r.lab.won}/{r.lab.n}
        </span>
      </span>
      <ChevronRight className="size-4 text-ink-3" aria-hidden />
    </Link>
  );
}
