import { ChevronDown, Dices, Link2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { formatMoney, formatPct } from "@/lib/format";
import type { Exposure, Simulation } from "./risk";

const share = (x: number) => `${x > 0 && x < 0.1 ? (x * 100).toFixed(1).replace(".", ",") : Math.round(x * 100)} %`;

/** Matchs joués dans plusieurs tickets en attente : ils gagnent ou perdent ensemble. */
export function ExposureNote({ list, currency }: { list: Exposure[]; currency: string }) {
  if (!list.length) return null;
  return (
    <Card className="border-warn/30 px-4 py-3 sm:px-5">
      <p className="flex items-center gap-2 text-sm font-medium">
        <Link2 className="size-4 text-warn" aria-hidden /> Tickets liés
      </p>
      <ul className="mt-1.5 space-y-1 text-xs text-ink-2">
        {list.slice(0, 4).map((e) => (
          <li key={e.match}>
            <span className="font-medium text-ink">{e.match}</span> dans {e.tickets} tickets en attente
            {e.stake > 0 ? <span className="data"> · {formatMoney(e.stake, currency)} engagés</span> : null}
          </li>
        ))}
      </ul>
      <p className="mt-1.5 text-[11px] leading-relaxed text-ink-3">Un seul résultat peut faire tomber tous ces tickets à la fois : c&apos;est un seul gros pari, pas plusieurs petits.</p>
    </Card>
  );
}

/** Simulation des prochains paris sans avance : la variance à attendre avec ce style de mises. */
export function SimulationCard({ sim, capital, currency }: { sim: Simulation; capital: number; currency: string }) {
  const tooBig = sim.stakeShare > 0.021;
  return (
    <Card>
      <details className="group">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 sm:px-5">
          <Dices className="size-4 text-ink-2" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Ce que le hasard peut faire</span>
            <span className="block text-[11px] text-ink-3">
              {sim.bets} prochains paris : 1 fois sur 10, capital sous <span className="data">{formatMoney(sim.p10End, currency)}</span>
            </span>
          </span>
          <ChevronDown className="size-4 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="border-t border-line px-4 py-4 sm:px-5">
          <p className="text-xs leading-relaxed text-ink-2">
            {sim.runs} séries simulées de {sim.bets} paris, avec tes mises et tes cotes habituelles ({sim.sample} paris réglés), en supposant des cotes justes :
            aucune avance, marge du bookmaker comprise.
          </p>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-[10px] uppercase tracking-wide text-ink-3">Capital médian</dt>
              <dd className="data mt-0.5 text-sm">{formatMoney(sim.medianEnd, currency)}</dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase tracking-wide text-ink-3">1 fois sur 10, sous</dt>
              <dd className="data mt-0.5 text-sm text-neg">{formatMoney(sim.p10End, currency)}</dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase tracking-wide text-ink-3">Coût de la marge</dt>
              <dd className="data mt-0.5 text-sm text-neg">{formatPct(sim.expectedYield)} <span className="text-[11px] text-ink-3">par € misé</span></dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase tracking-wide text-ink-3">Baisse max. typique</dt>
              <dd className="data mt-0.5 text-sm">−{share(sim.medianDrawdown)}</dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase tracking-wide text-ink-3">1 fois sur 10, au moins</dt>
              <dd className="data mt-0.5 text-sm text-neg">−{share(sim.p90Drawdown)}</dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase tracking-wide text-ink-3">Moitié du capital perdue</dt>
              <dd className={cn("data mt-0.5 text-sm", sim.halfLoss >= 0.1 ? "text-neg" : "text-ink")}>{share(sim.halfLoss)} des séries</dd>
            </div>
          </dl>
          <p className={cn("mt-3 rounded-lg px-3 py-2 text-xs leading-relaxed", tooBig ? "bg-warn/10 text-warn" : "bg-surface-2 text-ink-2")}>
            Mise moyenne : <span className="data">{formatMoney(sim.avgStake, currency)}</span>, soit {share(sim.stakeShare)} du capital actuel ({formatMoney(capital, currency)}).
            {tooBig
              ? " Le Lab conseille 2 % au plus par pari : au-delà, une mauvaise série creuse vite la bankroll, même avec de bons pronos."
              : " Dans la zone conseillée par le Lab (2 % au plus par pari)."}
          </p>
          <p className="mt-2 text-[10px] leading-relaxed text-ink-3">
            Sans avance, la marge fait perdre en moyenne ; un vrai avantage déplace ces chiffres, mais pas la taille des creux. Freebets exclus.
          </p>
        </div>
      </details>
    </Card>
  );
}
