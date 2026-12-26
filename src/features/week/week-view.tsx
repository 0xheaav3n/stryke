import { cn } from "@/lib/cn";
import type { WeekReport } from "@/features/bankroll/week-report";

const money = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(2).replace(".", ",")} €`;
const pct = (x: number | null) => (x == null ? "—" : `${x > 0 ? "+" : ""}${Math.round(x * 100)} %`);
const DAYS = ["L", "M", "M", "J", "V", "S", "D"];
const D = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" });
export const weekTitle = (r: WeekReport) => `Semaine du ${D.format(new Date(`${r.monday}T12:00:00Z`)).replace(/ .*/, "")} au ${D.format(new Date(`${r.sunday}T12:00:00Z`))}`;

/** Bilan de la semaine : toi contre le Lab, meilleur pari, jour par jour, à retenir. */
export function WeekView({ r }: { r: WeekReport }) {
  const max = Math.max(1, ...r.perDay.map((d) => Math.abs(d.profit)));
  const good = r.me.profit > 0;
  return (
    <div className="space-y-4">
      <div>
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent">{weekTitle(r)}</p>
        <h2 className="mt-1.5 text-[30px] font-extrabold leading-[1.02] tracking-tight">
          {r.me.n === 0 ? "Semaine sans pari." : good ? "Belle semaine." : r.me.profit < 0 ? "Semaine difficile." : "Semaine à l'équilibre."}
          {r.me.n > 0 && <span className={cn("block", good ? "text-accent" : r.me.profit < 0 ? "text-neg" : "text-ink-2")}>{money(r.me.profit)}</span>}
        </h2>
      </div>
      <div className="overflow-hidden rounded-3xl border border-line bg-[linear-gradient(150deg,color-mix(in_oklab,var(--color-accent)_8%,var(--color-surface)),var(--color-surface)_60%)]">
        <div className="flex p-4">
          <div className="flex-1">
            <p className="text-xs text-ink-3">Toi</p>
            <p className="figure text-[30px] font-extrabold">
              {r.me.won}/{r.me.n}
            </p>
            <p className="text-xs text-ink-2">paris gagnés · {pct(r.me.roi)}</p>
          </div>
          <div className="mx-4 w-px bg-line" />
          <div className="flex-1">
            <p className="text-xs text-ink-3">Le Lab</p>
            <p className="figure text-[30px] font-extrabold">
              {r.lab.won}/{r.lab.n}
            </p>
            <p className="text-xs text-ink-2">pronos passés · {pct(r.lab.roi)}</p>
          </div>
        </div>
        {r.best && (
          <div className="border-t border-line px-4 py-3">
            <p className="text-xs text-ink-3">Ton meilleur pari</p>
            <div className="mt-0.5 flex items-center gap-3">
              <b className="min-w-0 flex-1 truncate text-sm">
                {r.best.label} · cote {r.best.odds.toFixed(2).replace(".", ",")}
              </b>
              <b className="data text-pos">{money(r.best.profit)}</b>
            </div>
          </div>
        )}
        <div className="border-t border-line px-4 py-3">
          <p className="text-xs text-ink-3">Jour par jour</p>
          <div className="mt-2 flex h-20 items-end gap-1.5">
            {r.perDay.map((d) => (
              <span key={d.day} className="flex h-full flex-1 flex-col justify-end" title={`${d.n} pari(s) · ${money(d.profit)}`}>
                <i className={cn("block rounded", d.n === 0 ? "bg-surface-3" : d.profit >= 0 ? "bg-pos" : "bg-neg")} style={{ height: d.n === 0 ? 4 : `${Math.max(8, (Math.abs(d.profit) / max) * 100)}%` }} />
              </span>
            ))}
          </div>
          <div className="mt-1 flex gap-1.5 text-center text-[10px] text-ink-3">
            {DAYS.map((d, i) => (
              <span key={i} className="flex-1">
                {d}
              </span>
            ))}
          </div>
        </div>
        {r.notes.length > 0 && (
          <div className="border-t border-line px-4 py-3">
            <p className="text-xs text-ink-3">À retenir</p>
            {r.notes.map((n) => (
              <p key={n} className="mt-1 text-[13px] text-ink-2">
                {n}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
