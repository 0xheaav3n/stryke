import { Check, ChevronDown, Minus, X } from "lucide-react";
import { cn } from "@/lib/cn";
import type { DayReview, PickOutcome, ReviewTally } from "@/server/agents/day-review";

const n2 = (x: number) => x.toFixed(2).replace(".", ",");
const money = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${n2(Math.abs(x))} €`;
const tone = (x: number | null) => (x === null ? "text-ink-3" : x > 0 ? "text-pos" : x < 0 ? "text-neg" : "text-ink-2");
const DAY = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

const OUTCOME: Record<PickOutcome, { icon: typeof Check; cls: string; text: string }> = {
  WON: { icon: Check, cls: "bg-pos/15 text-pos", text: "Gagné" },
  LOST: { icon: X, cls: "bg-neg/15 text-neg", text: "Perdu" },
  UNVERIFIABLE: { icon: Minus, cls: "bg-ink-3/15 text-ink-3", text: "Non vérifiable" },
  VOID: { icon: Minus, cls: "bg-ink-3/15 text-ink-3", text: "Remboursé" },
  PENDING: { icon: Minus, cls: "bg-ink-3/15 text-ink-3", text: "En attente" },
};

function Tile({ title, t, note }: { title: string; t: ReviewTally; note?: string }) {
  return (
    <div className="rounded-2xl border border-line px-3 py-3">
      <p className="text-[11px] text-ink-3">{title}</p>
      {t.total === 0 ? (
        <p className="mt-1 text-sm text-ink-3">{note ?? "Aucun"}</p>
      ) : (
        <>
          <p className="data mt-1 text-xl font-semibold">
            {t.won}
            <span className="text-sm text-ink-3">/{t.settled}</span>
          </p>
          <p className={cn("data text-xs", tone(t.profit))}>{t.profit === null ? "—" : money(t.profit)}</p>
        </>
      )}
    </div>
  );
}

/**
 * Bilan du jour : le Lab face aux résultats, une fois le dernier match terminé. Chaque proposition, jouée ou non,
 * avec son résultat ; puis le récap. Il reste affiché jusqu'au billet suivant (midi), puis laisse la place.
 */
export function DayReviewCard({ review }: { review: DayReview }) {
  const { lab, main, played, notPlayed, missed } = review;
  const date = DAY.format(new Date(`${review.day}T12:00:00Z`));
  return (
    <section aria-labelledby="bilan-jour-titre">
      <div className="mb-3">
        <h2 id="bilan-jour-titre" className="scroll-mt-20 text-lg font-semibold">Bilan du jour</h2>
        <p className="text-xs text-ink-3">
          Résultats du {date} · ce que le Lab avait proposé, joué ou non
        </p>
      </div>
      <div className="rounded-3xl border border-line bg-surface px-4 py-4 sm:px-5">
        <p className="text-sm leading-relaxed">
          Le Lab a vu juste sur <span className="font-semibold">{lab.won} proposition{lab.won > 1 ? "s" : ""} sur {lab.settled}</span>
          {main.settled > 0 && main.settled !== lab.settled ? ` (pronostics principaux : ${main.won}/${main.settled})` : ""}.
          {played.total > 0
            ? ` Tu en as joué ${played.total} : ${played.won} gagnée${played.won > 1 ? "s" : ""}.`
            : " Tu n'en as joué aucune."}
          {missed.length > 0 ? ` ${missed.length} gagnante${missed.length > 1 ? "s" : ""} laissée${missed.length > 1 ? "s" : ""} passer.` : ""}
        </p>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <Tile title="Tout le Lab" t={lab} />
          <Tile title="Jouées" t={played} note="Aucune jouée" />
          <Tile title="Non jouées" t={notPlayed} note="Toutes jouées" />
        </div>
        <p className="mt-2 text-[10px] leading-relaxed text-ink-3">
          Gain fictif avec 1 € misé sur chaque proposition, à la cote du billet (hors propositions sans cote relevée).
          {review.unverifiable > 0 ? ` ${review.unverifiable} proposition${review.unverifiable > 1 ? "s" : ""} non vérifiable${review.unverifiable > 1 ? "s" : ""} avec le score seul : non comptée${review.unverifiable > 1 ? "s" : ""}.` : ""}
        </p>

        {missed.length > 0 && (
          <details className="group mt-4 rounded-2xl border border-warn/30 bg-warn/[0.06] px-3 py-2.5">
            <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-medium text-warn">
              <span>
                {missed.length} gagnante{missed.length > 1 ? "s" : ""} non jouée{missed.length > 1 ? "s" : ""}
              </span>
              <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <ul className="mt-1.5 space-y-0.5 text-xs text-ink-2">
              {missed.map((m) => (
                <li key={`${m.match}|${m.label}`} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate">
                    {m.label} <span className="text-ink-3">· {m.match}</span>
                  </span>
                  <span className="data shrink-0">{n2(m.odds)}</span>
                </li>
              ))}
            </ul>
          </details>
        )}

        <ul className="mt-4 divide-y divide-line border-t border-line">
          {review.matches.map((m) => (
            <li key={m.id} className="py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate text-sm font-semibold">{m.label}</span>
                <span className="data shrink-0 text-sm font-semibold">
                  {m.score ?? (m.state === "CANCELLED" ? "reporté" : m.state === "NO_RESULT" ? "score indisponible" : "en cours")}
                </span>
              </div>
              <p className="text-[11px] text-ink-3">{m.competition}</p>
              <ul className="mt-2 space-y-1.5">
                {m.picks.map((p) => {
                  const o = OUTCOME[p.outcome];
                  const Icon = o.icon;
                  return (
                    <li key={`${p.market}|${p.selection}`} className="flex items-center gap-2.5">
                      <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full", o.cls)} title={o.text}>
                        <Icon className="size-3.5" aria-hidden />
                        <span className="sr-only">{o.text}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={cn("block truncate text-[13px]", p.extra ? "text-ink-2" : "font-medium")}>{p.label}</span>
                        {p.extra && <span className="block text-[10px] text-ink-3">autre option de la table</span>}
                      </span>
                      <span className="data shrink-0 text-xs text-ink-2">{n2(p.odds)}{p.unpriced ? "*" : ""}</span>
                      <span
                        className={cn(
                          "w-[74px] shrink-0 rounded-full px-2 py-0.5 text-center text-[10px] font-medium",
                          p.played ? "bg-accent/15 text-accent" : "bg-ink-3/10 text-ink-3",
                        )}
                      >
                        {p.played ? "Jouée" : "Non jouée"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
        {review.matches.some((m) => m.picks.some((p) => p.unpriced)) && (
          <p className="mt-2 text-[10px] text-ink-3">* aucune cote relevée : cote juste estimée, hors gain fictif.</p>
        )}
      </div>
    </section>
  );
}
