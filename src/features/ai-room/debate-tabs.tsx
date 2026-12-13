"use client";

import { useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { cn } from "@/lib/cn";

/** Sélecteur de débats : un seul débat est joué à la fois ; les autres restent montés mais masqués. */
export function DebateTabs({ tabs, children }: { tabs: { id: string; label: string; hint: string; tone: string }[]; children: ReactNode[] }) {
  const [active, setActive] = useState(0);
  if (tabs.length <= 1) return <>{children}</>;
  return (
    <div>
      <div role="tablist" aria-label="Débats" className="no-scrollbar -mx-4 mb-3 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {tabs.map((t, i) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={i === active}
            onClick={() => setActive(i)}
            className={cn(
              "relative min-w-0 max-w-[16rem] shrink-0 rounded-xl border px-3 py-2 text-left transition-colors",
              i === active ? "border-line-strong bg-surface-2" : "border-line bg-surface hover:bg-surface-2/60",
            )}
          >
            <span className="block truncate text-xs font-medium">{t.label}</span>
            <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-ink-3">
              <span className="size-1.5 rounded-full" style={{ background: t.tone }} />
              {t.hint}
            </span>
            {i === active && <motion.span layoutId="debate-tab" className="absolute inset-x-3 -bottom-px h-0.5 bg-accent" />}
          </button>
        ))}
      </div>
      {children.map((c, i) => (
        <div key={tabs[i].id} role="tabpanel" hidden={i !== active}>
          {c}
        </div>
      ))}
    </div>
  );
}
