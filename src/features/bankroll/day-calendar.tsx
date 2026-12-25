"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format";

export interface CalendarDay {
  /** "YYYY-MM-DD", heure de Paris */
  key: string;
  profit: number;
  bets: number;
  won: number;
}

const MONTH = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });

/**
 * Calendrier du mois : chaque jour joué est vert (gain) ou rouge (perte), plus foncé quand l'écart est grand.
 * Toucher un jour ouvre ses paris dans l'historique.
 */
export function DayCalendar({ days, today, currency }: { days: CalendarDay[]; today: string; currency: string }) {
  const byKey = useMemo(() => new Map(days.map((d) => [d.key, d])), [days]);
  const months = useMemo(() => {
    const set = new Set([today.slice(0, 7), ...days.map((d) => d.key.slice(0, 7))]);
    return [...set].sort();
  }, [days, today]);
  const [mi, setMi] = useState(() => Math.max(0, months.indexOf(days[0]?.key.slice(0, 7) ?? today.slice(0, 7))));
  const month = months[mi] ?? today.slice(0, 7);
  const [y, mo] = month.split("-").map(Number) as [number, number];
  const first = new Date(Date.UTC(y, mo - 1, 1));
  const count = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const offset = (first.getUTCDay() + 6) % 7; // lundi en premier
  const inMonth = days.filter((d) => d.key.startsWith(month));
  const scale = Math.max(1, ...inMonth.map((d) => Math.abs(d.profit)));
  const played = inMonth.length;
  const winning = inMonth.filter((d) => d.profit > 0).length;
  const total = Math.round(inMonth.reduce((a, d) => a + d.profit, 0) * 100) / 100;

  const open = (key: string) => {
    const el = document.getElementById(`jour-${key}`);
    if (!el) return;
    if (el instanceof HTMLDetailsElement) el.open = true;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="rounded-3xl border border-line bg-surface p-4">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setMi(mi - 1)} disabled={mi === 0} aria-label="Mois précédent" className="grid size-8 place-items-center rounded-full text-ink-2 hover:bg-surface-2 disabled:opacity-30">
          <ChevronLeft className="size-4" />
        </button>
        <p className="flex-1 text-[15px] font-semibold first-letter:uppercase">{MONTH.format(first)}</p>
        <button type="button" onClick={() => setMi(mi + 1)} disabled={mi >= months.length - 1} aria-label="Mois suivant" className="grid size-8 place-items-center rounded-full text-ink-2 hover:bg-surface-2 disabled:opacity-30">
          <ChevronRight className="size-4" />
        </button>
      </div>
      <p className="mt-0.5 px-1 text-xs text-ink-3">
        {played ? (
          <>
            {played} jour{played > 1 ? "s" : ""} joué{played > 1 ? "s" : ""} · {winning} gagnant{winning > 1 ? "s" : ""} ·{" "}
            <span className={cn("data font-semibold", total > 0 ? "text-pos" : total < 0 ? "text-neg" : "")}>{formatMoney(total, currency, true)}</span>
          </>
        ) : (
          "Aucun pari réglé ce mois-ci"
        )}
      </p>
      <div className="mt-3 grid grid-cols-7 gap-1.5 text-center text-[10px] font-medium text-ink-3">
        {["L", "M", "M", "J", "V", "S", "D"].map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      <div className="mt-1.5 grid grid-cols-7 gap-1.5">
        {Array.from({ length: offset }, (_, i) => (
          <span key={`v${i}`} />
        ))}
        {Array.from({ length: count }, (_, i) => {
          const key = `${month}-${String(i + 1).padStart(2, "0")}`;
          const d = byKey.get(key);
          const strength = d ? 0.3 + 0.7 * Math.min(1, Math.abs(d.profit) / scale) : 0;
          const bg = !d ? undefined : d.profit > 0 ? `color-mix(in oklab, var(--color-pos) ${Math.round(strength * 100)}%, var(--color-surface-2))` : d.profit < 0 ? `color-mix(in oklab, var(--color-neg) ${Math.round(strength * 100)}%, var(--color-surface-2))` : "var(--color-line-strong)";
          const label = d ? `${key} : ${d.bets} pari${d.bets > 1 ? "s" : ""}, ${formatMoney(d.profit, currency, true)}` : undefined;
          return (
            <button
              key={key}
              type="button"
              disabled={!d}
              onClick={() => open(key)}
              aria-label={label}
              title={label}
              style={{ background: bg }}
              className={cn(
                "data grid aspect-square place-items-center rounded-lg text-[11px] font-semibold transition-transform active:scale-90",
                d ? (d.profit !== 0 ? "text-bg" : "text-ink-2") : "bg-surface-2 text-ink-3",
                key === today && "outline outline-2 -outline-offset-2 outline-accent",
              )}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex gap-3 text-[11px] text-ink-3">
        <span className="flex items-center gap-1"><i className="size-2.5 rounded-sm bg-pos" />gain</span>
        <span className="flex items-center gap-1"><i className="size-2.5 rounded-sm bg-neg" />perte</span>
        <span className="flex items-center gap-1"><i className="size-2.5 rounded-sm bg-surface-2 ring-1 ring-line-strong" />pas de pari</span>
        <span className="ml-auto">Touche un jour pour voir ses paris</span>
      </div>
    </div>
  );
}
