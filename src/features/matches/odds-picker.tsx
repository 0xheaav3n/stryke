"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { Check, Layers } from "lucide-react";
import { slip, useSlip } from "@/features/bankroll/slip-store";
import { flyToSlip } from "@/features/bankroll/fly-to-slip";
import { formatOdds } from "@/lib/format";
import { cn } from "@/lib/cn";

interface Quote {
  id: number;
  market: string;
  selection: string;
  price: number;
  bookmaker?: string;
  avgPrice?: number | null;
  winamax?: number | null;
}

/** Cotes de la fiche match : un toucher ajoute (ou retire) la sélection du bulletin. */
export function OddsPicker({ matchId, matchLabel, competition, quotes, disabled }: { matchId: string; matchLabel: string; competition: string; quotes: Quote[]; disabled: boolean }) {
  const legs = useSlip();
  const markets = [...new Set(quotes.map((q) => q.market))];
  const count = legs.length;
  return (
    <div className="space-y-3">
      {markets.map((market) => (
        <div key={market}>
          <p className="mb-1.5 text-xs text-ink-3">{market}</p>
          <div className="grid grid-flow-col auto-cols-fr gap-2">
            {quotes.filter((q) => q.market === market).map((q) => {
              const leg = legs.find((l) => l.matchId === matchId && l.market === q.market && l.selection === q.selection);
              return (
                <button
                  key={q.id}
                  type="button"
                  disabled={disabled}
                  onClick={(e) => {
                    if (leg) return slip.remove(leg.key);
                    flyToSlip(e.currentTarget, formatOdds(q.price));
                    slip.add({ matchId, matchLabel, competition, market: q.market, selection: q.selection, odds: q.price });
                  }}
                  aria-pressed={!!leg}
                  className={cn(
                    "relative rounded-lg border px-2 py-2 text-center transition-all active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50",
                    leg ? "border-accent/70 bg-accent/15" : "border-line bg-surface-2 hover:border-line-strong",
                  )}
                >
                  {leg && <Check className="absolute right-1.5 top-1.5 size-3 text-accent" />}
                  <p className="truncate text-[11px] text-ink-3">{q.selection}</p>
                  <p className="data text-sm font-semibold">{formatOdds(q.price)}</p>
                  <p className="tabular truncate text-[10px] text-ink-3">{q.bookmaker?.replace(" (FR)", "") ?? `${Math.round(100 / q.price)} % impl.`}</p>
                  {q.winamax ? <p className="tabular truncate text-[10px] font-medium text-[#e4232b]">Winamax {formatOdds(q.winamax)}</p> : null}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {disabled && <p className="text-[11px] text-ink-3">Match commencé ou terminé : il ne peut plus être ajouté à un pari.</p>}
      <AnimatePresence>
        {count > 0 && (
          <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} className="flex items-center justify-between gap-2 rounded-xl border border-accent/30 bg-accent/10 px-3 py-2">
            <p className="flex items-center gap-1.5 text-xs text-ink">
              <Layers className="size-3.5 text-accent" />
              Mes paris : {count} sélection{count > 1 ? "s" : ""}{count > 1 ? " · combiné" : ""}
            </p>
            <Link href="/bankroll#paris-titre" className="rounded-lg bg-accent px-2.5 py-1.5 text-[11px] font-medium text-bg font-semibold">Voir mes paris</Link>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
