"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/cn";

/**
 * Onglets de la fiche match : tout est rendu par le serveur, l'onglet choisi est seulement affiché (sans attente).
 * L'onglet ouvert est gardé dans l'adresse (#series…) : un retour arrière ou un rafraîchissement le rouvre.
 */
export function MatchTabs({ tabs, accent }: { tabs: { id: string; label: string; content: React.ReactNode }[]; accent?: { bg: string; fg: string } }) {
  const [active, setActive] = useState(tabs[0]?.id ?? "");
  const reduce = useReducedMotion();
  const bar = useRef<HTMLDivElement>(null);

  // onglet de l'adresse à l'ouverture
  useEffect(() => {
    const id = window.location.hash.slice(1);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture de l'adresse, disponible seulement dans le navigateur
    if (id && tabs.some((t) => t.id === id)) setActive(id);
  }, [tabs]);

  // onglet actif ramené dans la partie visible de la barre (petits écrans)
  useEffect(() => {
    const el = bar.current?.querySelector<HTMLElement>(`[data-tab="${active}"]`);
    el?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "nearest", inline: "center" });
  }, [active, reduce]);

  const choose = (id: string) => {
    setActive(id);
    history.replaceState(null, "", `#${id}`);
  };

  return (
    <div>
      <div className="sticky top-[calc(var(--safe-top)+60px)] z-20 -mx-4 -mt-3 bg-bg/70 py-2 backdrop-blur-xl sm:mx-0 lg:top-2">
        <div
          ref={bar}
          role="tablist"
          aria-label="Sections du match"
          className="no-scrollbar flex gap-1.5 overflow-x-auto px-4 [mask-image:linear-gradient(90deg,black,black_calc(100%-28px),transparent)] sm:px-0"
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              data-tab={t.id}
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={active === t.id}
              aria-controls={`panel-${t.id}`}
              onClick={() => choose(t.id)}
              className={cn("relative h-9 shrink-0 rounded-full px-4 text-[13px] font-medium transition-colors", active === t.id ? (accent ? "font-semibold" : "text-bg") : "bg-surface-2/80 text-ink-2 hover:text-ink")}
              // onglet choisi : couleur de l'équipe favorite
              style={active === t.id && accent ? { color: accent.fg } : undefined}
            >
              {active === t.id && (
                <motion.span
                  layoutId="match-tab-indicator"
                  aria-hidden
                  className="absolute inset-0 rounded-full bg-ink"
                  style={accent ? { background: accent.bg, boxShadow: `0 6px 18px -6px ${accent.bg}` } : undefined}
                  transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 40 }}
                />
              )}
              <span className="relative">{t.label}</span>
            </button>
          ))}
        </div>
      </div>
      {tabs.map((t) =>
        active === t.id ? (
          <motion.div
            key={t.id}
            id={`panel-${t.id}`}
            role="tabpanel"
            aria-labelledby={`tab-${t.id}`}
            initial={reduce ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
            className="pt-3"
          >
            {t.content}
          </motion.div>
        ) : (
          // les autres onglets restent dans la page (déjà rendus), seulement cachés
          <div key={t.id} id={`panel-${t.id}`} role="tabpanel" aria-labelledby={`tab-${t.id}`} hidden className="pt-3">
            {t.content}
          </div>
        ),
      )}
    </div>
  );
}
