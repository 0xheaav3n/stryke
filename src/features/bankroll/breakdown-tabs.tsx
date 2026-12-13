"use client";

import { useState } from "react";
import type { BreakdownRow } from "./calc";
import { formatMoney, formatPct } from "@/lib/format";
import { cn } from "@/lib/cn";

const TABS = [
  { key: "competition", label: "Compétition" },
  { key: "market", label: "Marché" },
  { key: "agent", label: "Agent" },
] as const;

export function BreakdownTabs({ data }: { data: Record<(typeof TABS)[number]["key"], BreakdownRow[]> }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("competition");
  const rows = data[tab];
  return (
    <div>
      <div role="tablist" className="mb-3 inline-flex rounded-lg border border-line bg-surface-2 p-0.5">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn("rounded-md px-3 py-1.5 text-xs font-medium transition-colors", tab === t.key ? "bg-surface-3 text-ink" : "text-ink-3 hover:text-ink-2")}
          >
            {t.label}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-xs text-ink-3">Aucun pari à analyser.</p>
      ) : (
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-[440px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[11px] text-ink-3">
                <th className="px-4 py-2 font-normal sm:pl-0">{TABS.find((t) => t.key === tab)!.label}</th>
                <th className="px-2 py-2 text-right font-normal">Paris</th>
                <th className="px-2 py-2 text-right font-normal">Réussite</th>
                <th className="px-2 py-2 text-right font-normal">Misé</th>
                <th className="px-2 py-2 text-right font-normal">Résultat</th>
                <th className="px-4 py-2 text-right font-normal sm:pr-0">Yield</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.key}>
                  <td className="max-w-[160px] truncate px-4 py-2.5 sm:pl-0">{r.key}</td>
                  <td className="data px-2 py-2.5 text-right text-ink-2">{r.bets}</td>
                  <td className="data px-2 py-2.5 text-right text-ink-2">{formatPct(r.hitRate, false)}</td>
                  <td className="data px-2 py-2.5 text-right text-ink-2">{formatMoney(r.staked)}</td>
                  <td className={cn("data px-2 py-2.5 text-right font-medium", r.profit > 0 ? "text-pos" : r.profit < 0 ? "text-neg" : "text-ink-2")}>{formatMoney(r.profit, "EUR", true)}</td>
                  <td className={cn("data px-4 py-2.5 text-right sm:pr-0", (r.yield ?? 0) > 0 ? "text-pos" : (r.yield ?? 0) < 0 ? "text-neg" : "text-ink-2")}>{formatPct(r.yield)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
