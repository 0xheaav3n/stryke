"use client";

import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { formatOdds } from "@/lib/format";
import { picksFor, priceSameMatch } from "./same-match";

const MAX_PICKS = 4;
const pc = (p: number) => `${p >= 0.995 ? 99 : p < 0.005 ? "<1" : Math.round(p * 100)} %`;

/**
 * Créer un combiné sur ce match : la chance que toutes les sélections passent ensemble, lue dans la grille des scores
 * du Lab, et la cote juste qui en découle (au-dessus, le bookmaker paie plus que le risque).
 */
export function SameMatchCard({ matrix, home, away, odds }: { matrix: number[][]; home: string; away: string; odds: { market: string; selection: string; price: number }[] }) {
  const picks = useMemo(() => picksFor(home, away), [home, away]);
  const [chosen, setChosen] = useState<string[]>(["o2.5", "btts"]);
  const selected = picks.filter((p) => chosen.includes(p.id));
  const r = priceSameMatch(matrix, selected);
  const groups = [...new Set(picks.map((p) => p.group))];
  const priceOf = (market?: string, selection?: string) => odds.find((o) => o.market === market && o.selection === selection)?.price ?? null;
  const prices = selected.map((p) => priceOf(p.market, p.selection));
  const product = prices.every((x) => x !== null) && prices.length > 1 ? prices.reduce((a, x) => a! * x!, 1)! : null;
  const fair = r.joint > 0 ? 1 / r.joint : null;
  const toggle = (id: string) =>
    setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length >= MAX_PICKS ? c : [...c, id]));
  const effect = selected.length > 1 && !r.impossible ? r.joint / r.naive : null;

  return (
    <Card className="px-4 py-4 sm:px-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-ink-3">Combiné du match</p>
        <p className="text-[11px] text-ink-3">
          {selected.length}/{MAX_PICKS} sélections
        </p>
      </div>

      <div className="mt-3 rounded-2xl bg-surface-2 p-4">
        {selected.length === 0 ? (
          <p className="py-3 text-center text-sm text-ink-3">Choisis jusqu&apos;à {MAX_PICKS} sélections ci-dessous.</p>
        ) : r.impossible ? (
          <p className="py-3 text-center text-sm text-neg">Ces sélections ne peuvent pas passer ensemble.</p>
        ) : (
          <>
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-[10px] text-ink-3">Chance que tout passe</p>
                <p className="figure text-4xl leading-none">{pc(r.joint)}</p>
              </div>
              <div className="text-right">
                <p className="text-[10px] text-ink-3">Cote juste</p>
                <p className="data text-2xl font-semibold text-accent">{fair ? formatOdds(fair) : "—"}</p>
              </div>
            </div>
            {effect !== null && (
              <p className={cn("mt-3 text-xs", effect > 1.05 ? "text-pos" : effect < 0.95 ? "text-warn" : "text-ink-2")}>
                {effect > 1.05
                  ? `Ces sélections vont ensemble : ${pc(r.joint)} au lieu de ${pc(r.naive)} si elles étaient indépendantes.`
                  : effect < 0.95
                    ? `Ces sélections se contrarient : ${pc(r.joint)} au lieu de ${pc(r.naive)} si elles étaient indépendantes.`
                    : `Sélections presque indépendantes (${pc(r.naive)} en les multipliant).`}
              </p>
            )}
            {product !== null && fair !== null && (
              <p className="mt-1.5 text-xs text-ink-2">
                Cotes séparées multipliées : <b className="data text-ink">{formatOdds(product)}</b>
                {product > fair * 1.03 ? " · au-dessus de la cote juste" : product < fair * 0.97 ? " · en dessous de la cote juste" : " · proche de la cote juste"}
              </p>
            )}
            <p className="mt-2 text-[11px] text-ink-3">Si ton « créer un pari » paie plus que {fair ? formatOdds(fair) : "—"}, il rapporte plus que le risque selon le Lab.</p>
          </>
        )}
      </div>

      <div className="mt-4 space-y-3">
        {groups.map((g) => (
          <div key={g}>
            <p className="mb-1.5 text-[11px] text-ink-3">{g}</p>
            <div className="flex flex-wrap gap-1.5">
              {picks
                .filter((p) => p.group === g)
                .map((p) => {
                  const on = chosen.includes(p.id);
                  const idx = selected.findIndex((x) => x.id === p.id);
                  return (
                    <button
                      key={p.id}
                      onClick={() => toggle(p.id)}
                      aria-pressed={on}
                      disabled={!on && chosen.length >= MAX_PICKS}
                      className={cn(
                        "min-h-9 max-w-full truncate rounded-full border px-3 text-xs transition-colors disabled:opacity-40",
                        on ? "border-transparent bg-accent font-medium text-bg" : "border-line-strong text-ink-2 hover:text-ink",
                      )}
                    >
                      {p.label}
                      {on && idx >= 0 && <span className="data ml-1.5 opacity-70">{pc(r.each[idx] ?? 0)}</span>}
                    </button>
                  );
                })}
            </div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[10px] leading-relaxed text-ink-3">Grille des scores du Lab (forces d&apos;attaque et de défense, tirs cadrés compris). Les cotes « créer un pari » du bookmaker ne sont pas publiées : compare-les toi-même à la cote juste.</p>
    </Card>
  );
}
