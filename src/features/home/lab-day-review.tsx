import { Check, ChevronDown, Minus, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { CountUp } from "@/components/ui/count-up";
import type { DayReview, PickOutcome } from "@/server/agents/day-review";

const n2 = (x: number) => x.toFixed(2).replace(".", ",");
const money = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${n2(Math.abs(x))} €`;
const DAY = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const KIND: Record<string, string> = { sûr: "Pronos sûrs", surprise: "Belles surprises", joueur: "Joueurs" };
const MARK: Record<PickOutcome, { icon: typeof Check; cls: string; text: string }> = {
  WON: { icon: Check, cls: "text-pos", text: "Passé" },
  LOST: { icon: X, cls: "text-neg", text: "Raté" },
  UNVERIFIABLE: { icon: Minus, cls: "text-ink-3", text: "Non vérifiable" },
  VOID: { icon: Minus, cls: "text-ink-3", text: "Remboursé" },
  PENDING: { icon: Minus, cls: "text-ink-3", text: "En attente" },
};

/**
 * Bilan du Lab sur l'accueil, de la fin du dernier match jusqu'au billet de midi : combien de pronos du Lab sont
 * passés, par type, tes paris sur ces matchs, puis le détail match par match.
 */
export function LabDayReview({ review }: { review: DayReview }) {
  const { lab, played, missed } = review;
  const rate = lab.settled ? Math.round((lab.won / lab.settled) * 100) : null;
  return (
    <section aria-labelledby="bilan-jour-titre" className="overflow-hidden rounded-3xl border border-accent/30 bg-[linear-gradient(180deg,color-mix(in_oklab,var(--color-accent)_8%,var(--color-surface)),var(--color-surface)_45%)]">
      <div className="flex items-center gap-2 px-4 pt-4">
        <Sparkles className="size-3.5 text-accent" aria-hidden />
        <h2 id="bilan-jour-titre" className="scroll-mt-24 text-[11px] font-bold uppercase tracking-[0.14em] text-accent">
          Bilan du Lab · {DAY.format(new Date(`${review.day}T12:00:00Z`))}
        </h2>
        <span className="ml-auto text-xs text-ink-3">
          {review.matches.length} match{review.matches.length > 1 ? "s" : ""}
        </span>
      </div>
      <div className="flex items-baseline gap-3 px-4 pb-2 pt-2">
        <p className="figure text-[44px] font-extrabold leading-none tracking-tight">
          <CountUp value={String(lab.won)} />
          <span className="text-2xl text-ink-3">/{lab.settled}</span>
        </p>
        <p className="text-[13px] leading-snug text-ink-2">
          {lab.won > 1 ? "pronos passés" : "prono passé"}
          {rate != null && <> · {rate}&nbsp;%</>}
          {lab.profit != null && (
            <>
              <br />à 1 € par prono coté : <b className={lab.profit >= 0 ? "text-pos" : "text-neg"}>{money(lab.profit)}</b>
            </>
          )}
        </p>
      </div>
      {review.byKind.length > 0 && (
        <ul className="space-y-2 px-4 pb-3 pt-1">
          {review.byKind.map(({ kind, t }) => (
            <li key={kind} className="flex items-center gap-3 text-[12.5px]">
              <span className="w-28 shrink-0 text-ink-2">{KIND[kind] ?? kind}</span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                <i className="block h-full rounded-full bg-pos" style={{ width: `${t.settled ? (t.won / t.settled) * 100 : 0}%` }} />
              </span>
              <b className="data w-9 text-right">
                {t.won}/{t.settled}
              </b>
            </li>
          ))}
        </ul>
      )}
      <p className="flex items-center gap-2 border-t border-line px-4 py-2.5 text-[13px] text-ink-2">
        Tes paris sur ces matchs
        <b className="ml-auto text-ink">{played.total ? `${played.won} passé${played.won > 1 ? "s" : ""} sur ${played.settled}` : "aucun"}</b>
      </p>
      {missed.length > 0 && (
        <p className="border-t border-line px-4 py-2.5 text-[13px] leading-snug text-ink-2">
          Passé, non joué : <b className="text-ink">{missed[0]!.label}</b> ({n2(missed[0]!.odds)}){missed.length > 1 ? ` et ${missed.length - 1} autre${missed.length > 2 ? "s" : ""}` : ""}
        </p>
      )}
      <details className="group border-t border-line">
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-[13.5px] font-semibold">
          Le détail, match par match
          <ChevronDown className="ml-auto size-4 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <ul className="divide-y divide-line border-t border-line">
          {review.matches.map((m) => (
            <li key={m.id} className="px-4 py-2.5">
              <p className="flex items-center text-sm font-semibold">
                <span className="min-w-0 flex-1 truncate">{m.label}</span>
                <b className="data shrink-0">{m.score?.replace("-", " – ") ?? (m.state === "CANCELLED" ? "reporté" : "—")}</b>
              </p>
              <ul className="mt-1 space-y-1">
                {m.picks.map((p) => {
                  const o = MARK[p.outcome];
                  const Icon = o.icon;
                  return (
                    <li key={p.market + p.selection} className="flex items-center gap-2 text-[13px]">
                      <Icon className={cn("size-3.5 shrink-0", o.cls)} aria-label={o.text} />
                      <span className="min-w-0 flex-1 truncate text-ink-2">{p.label}</span>
                      <span className="data shrink-0 text-xs text-ink-3">
                        {p.unpriced ? "≥ " : ""}
                        {n2(p.odds)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
        <p className="border-t border-line px-4 py-2.5 text-[11px] leading-snug text-ink-3">
          Gain à 1 € par prono, à la cote relevée ; les pronos à « cote minimale » comptent dans la réussite, pas dans le gain.
          {review.unverifiable > 0 ? ` ${review.unverifiable} non vérifiable${review.unverifiable > 1 ? "s" : ""}, non compté${review.unverifiable > 1 ? "s" : ""}.` : ""}
        </p>
      </details>
    </section>
  );
}
