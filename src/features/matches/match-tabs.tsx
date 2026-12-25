"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";

/** Onglets de la fiche match : tout est rendu par le serveur, l'onglet choisi est seulement affiché (sans attente). */
export function MatchTabs({ tabs }: { tabs: { id: string; label: string; content: React.ReactNode }[] }) {
  const [active, setActive] = useState(tabs[0]?.id ?? "");
  return (
    <div>
      <div role="tablist" aria-label="Sections du match" className="no-scrollbar glass sticky top-[calc(var(--safe-top)+60px)] z-20 lg:top-2 -mx-4 flex gap-1 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:rounded-xl sm:border sm:px-1.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={active === t.id}
            onClick={() => setActive(t.id)}
            className={cn("relative min-h-11 shrink-0 px-3 text-sm transition-colors", active === t.id ? "font-medium text-ink" : "text-ink-3 hover:text-ink-2")}
          >
            {t.label}
            {active === t.id && <span aria-hidden className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-accent" />}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div key={t.id} role="tabpanel" hidden={active !== t.id} className="pt-4">
          {t.content}
        </div>
      ))}
    </div>
  );
}
