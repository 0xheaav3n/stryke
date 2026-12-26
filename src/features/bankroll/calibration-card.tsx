import { BadgeCheck } from "lucide-react";
import { cn } from "@/lib/cn";
import { binOf, biggestShift, EDGES, fitCurve, mergeBins } from "@/server/agents/calibration";
import { HISTORY_MODEL } from "@/server/agents/calibration-history";
import { getCalibration } from "@/server/services/calibration";

const pc = (p: number) => `${Math.round(p * 100)}\u00a0%`;
const LABELS = EDGES.slice(1).map((hi, i) => (i === EDGES.length - 2 ? `${Math.round(EDGES[i]! * 100)} %+` : `${Math.round(EDGES[i]! * 100)}-${Math.round(hi * 100)} %`));

/**
 * « Le Lab est-il bien réglé ? » : quand il annonce X %, combien passent (historique + ses pronos réels), la correction
 * appliquée, et son bilan quand il s'écarte des bookmakers.
 */
export async function CalibrationCard() {
  const cal = await getCalibration(new Date());
  // tranches du modèle (là où la correction compte) : historique + pronos réels du Lab
  const bins = mergeBins(HISTORY_MODEL, cal.live.model);
  const curve = fitCurve(bins).filter((c) => c.said >= 0.38);
  const shift = biggestShift(fitCurve(bins).filter((c) => c.said >= 0.5));
  const d = cal.disagree;
  const thousands = Math.round(cal.historyMatches / 1000);
  return (
    <section className="rounded-3xl border border-line bg-surface p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <BadgeCheck className="size-4 text-accent" aria-hidden />
        <h2 className="text-[15px] font-semibold">Le Lab est-il bien réglé ?</h2>
      </div>
      <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">Quand le modèle dit… ça passe</p>
      <ul className="mt-2 space-y-2">
        {curve.map((c) => {
          const ok = Math.abs(c.seen - c.said) < 0.04;
          return (
            <li key={c.said} className="flex items-center gap-2 text-xs">
              <span className="w-16 shrink-0 text-ink-3">{LABELS[binOf(c.said)]}</span>
              <span className="relative h-3.5 flex-1 rounded-md bg-surface-2">
                <i className={cn("absolute inset-y-0 left-0 rounded-md", ok ? "bg-pos" : "bg-warn")} style={{ width: `${c.seen * 100}%` }} />
                <u className="absolute -inset-y-1 w-0.5 bg-ink" style={{ left: `${c.said * 100}%` }} title={`annoncé ${pc(c.said)}`} />
              </span>
              <b className="data w-10 shrink-0 text-right">{pc(c.seen)}</b>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[11px] leading-snug text-ink-3">
        Trait : ce que le modèle annonçait. Barre : ce qui s&apos;est passé, sur {thousands} 000 matchs passés{cal.live.n ? ` et ${cal.live.n} pronos réels du Lab` : ""}.
      </p>
      {shift && Math.abs(shift.fixed - shift.said) >= 0.02 && (
        <div className="mt-3 rounded-2xl border border-warn/40 px-3 py-2.5">
          <p className="text-sm font-semibold">Correction appliquée</p>
          <p className="mt-0.5 text-[13px] leading-snug text-ink-2">
            Le modèle était trop sûr de lui sur les gros favoris : ses {pc(shift.said)} comptent maintenant pour {pc(shift.fixed)}. Les cotes des bookmakers, elles, sont justes. Recalculé chaque lundi.
          </p>
        </div>
      )}
      <div className="mt-3 rounded-2xl bg-surface-2 px-3 py-2.5">
        <p className="text-sm font-semibold">Contre le marché</p>
        <p className="mt-0.5 text-[13px] leading-snug text-ink-2">
          {d.n >= 5
            ? `Quand le Lab s'écarte des bookmakers de 8 points ou plus : ${d.n} pronos, ${d.won} passés (${pc(d.won / d.n)}), ${d.profit >= 0 ? "+" : ""}${Math.round((d.profit / d.staked) * 100)}\u00a0% de rentabilité.`
            : `Pas encore assez de pronos où le Lab s'écarte des bookmakers (${d.n} pour l'instant) pour juger.`}
        </p>
      </div>
    </section>
  );
}
