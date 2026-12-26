import Link from "next/link";
import { Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";
import type { BilanLine, LabBilan } from "./lab-bilan";

const pct = (x: number | null) => (x == null ? "—" : `${Math.round(x * 100)} %`);
const roiText = (x: number | null) => (x == null ? "—" : `${x > 0 ? "+" : ""}${Math.round(x * 100)} %`);
const tone = (x: number | null) => (x == null ? "text-ink-3" : x > 0 ? "text-pos" : x < 0 ? "text-neg" : "text-ink-2");

/**
 * Bilan du Lab dans la Bankroll : ses pronostics réglés (sans mise réelle) sur 7 jours, 30 jours et la saison, par type
 * de pari, à côté de mes propres paris sur la saison.
 */
export function LabBilanCard({ bilan, mine }: { bilan: LabBilan; mine: BilanLine }) {
  const periods: [string, BilanLine][] = [
    ["7 jours", bilan.d7],
    ["30 jours", bilan.d30],
    ["Saison", bilan.season],
  ];
  return (
    <section aria-labelledby="bilan-lab" className="rounded-3xl border border-line bg-surface">
      <div className="flex items-center gap-2 px-4 pt-4">
        <Sparkles className="size-3.5 text-accent" aria-hidden />
        <h2 id="bilan-lab" className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent">Bilan du Lab</h2>
        <Link href="/bankroll/semaine" className="ml-auto text-xs font-medium text-accent">Bilan de la semaine ›</Link>
        <Link href="/lab?vue=historique" className="text-xs text-ink-3 hover:text-ink">Détails</Link>
      </div>
      {bilan.season.n === 0 ? (
        <p className="px-4 pb-4 pt-2 text-sm leading-relaxed text-ink-2">Aucun pronostic du Lab réglé cette saison. Chacun est suivi automatiquement, sans mise, et réglé sur le score final.</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 px-4 pt-3">
            {periods.map(([label, l]) => (
              <div key={label} className="rounded-2xl border border-line bg-surface-2/60 px-3 py-2.5">
                <p className="text-[11px] text-ink-3">{label}</p>
                <p className="figure text-2xl">{pct(l.rate)}</p>
                <p className="text-[11px] text-ink-3">
                  {l.won}/{l.n} passés
                </p>
                <p className={cn("data text-xs font-semibold", tone(l.roi))}>{roiText(l.roi)} rentabilité</p>
              </div>
            ))}
          </div>
          {bilan.byType.length > 0 && (
            <ul className="mt-3 divide-y divide-line border-t border-line">
              {bilan.byType.map((t) => (
                <li key={t.type} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="min-w-0 flex-1 truncate">{t.type}</span>
                  <span className="data text-xs text-ink-3">
                    {t.won}/{t.n}
                  </span>
                  <span className="data w-12 text-right font-semibold">{pct(t.rate)}</span>
                  <span className={cn("data w-14 text-right text-xs font-semibold", tone(t.roi))}>{roiText(t.roi)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-center gap-3 border-t border-line px-4 py-3 text-sm">
            <span className="min-w-0 flex-1 text-ink-2">Mes paris cette saison</span>
            {mine.n ? (
              <>
                <span className="data font-semibold">{pct(mine.rate)}</span>
                <span className={cn("data text-xs font-semibold", tone(mine.roi))}>{roiText(mine.roi)}</span>
              </>
            ) : (
              <span className="text-xs text-ink-3">aucun pari réglé</span>
            )}
          </div>
          <p className="px-4 pb-3 text-[11px] leading-snug text-ink-3">
            Rentabilité : gain moyen pour 1 € misé sur chaque pronostic (cotes relevées seulement). Pour mes paris : bénéfice divisé par les mises.
          </p>
        </>
      )}
    </section>
  );
}
