"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Ticket, X } from "lucide-react";
import { openTable } from "./table-window";

type Daily = { ready: true; debateId: string; matches: number; picks: number; strong: number } | { ready: false };
const SEEN = "stryke-daily-seen";
export const DAILY_SEEN_EVENT = "stryke-daily-seen";
/** La notification du billet est-elle (ou va-t-elle être) affichée ? */
export const dailyPending = (d: { ready: boolean; debateId?: string }) => d.ready && localStorage.getItem(SEEN) !== d.debateId;

/**
 * À l'arrivée dans l'application (ou au retour sur elle), prévient que le billet du jour est disponible, une fois
 * par billet. « Voir le billet » mène à l'Avis du Lab de l'accueil.
 */
export function DailyNotice() {
  const router = useRouter();
  const [daily, setDaily] = useState<Daily | null>(null);

  const check = useCallback(async () => {
    try {
      const res = await fetch("/api/lab/daily", { cache: "no-store" });
      if (!res.ok) return;
      const d = (await res.json()) as Daily;
      if (dailyPending(d)) setDaily(d);
    } catch {
      /* hors ligne : on réessaiera au prochain retour */
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(check, 1200);
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [check]);

  const seen = () => {
    if (daily?.ready) localStorage.setItem(SEEN, daily.debateId);
    setDaily(null);
    // la notification du bilan attend que celle du billet soit fermée
    window.dispatchEvent(new Event(DAILY_SEEN_EVENT));
  };
  const open = () => {
    if (!daily?.ready) return;
    const id = daily.debateId;
    seen();
    if (window.location.pathname === "/lab") openTable(id);
    // le billet s'affiche sur l'accueil (Avis du Lab)
    else if (window.location.pathname === "/") document.getElementById("avis-lab")?.scrollIntoView({ behavior: "smooth", block: "start" });
    else router.push("/#avis-lab");
  };

  // affichée au-dessus de toute l'application (en dehors du contenu de la page)
  if (typeof document === "undefined" || !daily) return null;
  return createPortal(
    <AnimatePresence>
      {daily.ready && (
        <motion.div
          role="status"
          className="fixed inset-x-3 top-[max(12px,env(safe-area-inset-top))] z-[65] mx-auto max-w-md"
          initial={{ y: -80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -80, opacity: 0 }}
          transition={{ type: "spring", stiffness: 300, damping: 28 }}
        >
          <div className="flex items-center gap-3 rounded-2xl border border-accent/40 bg-surface/95 p-3 shadow-[0_12px_40px_rgba(0,0,0,0.5)] backdrop-blur-md">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">
              <Ticket className="size-5" aria-hidden />
            </span>
            <button type="button" onClick={open} className="min-w-0 flex-1 text-left">
              <span className="block text-sm font-semibold">Le billet du jour est disponible</span>
              <span className="block text-xs text-ink-2">
                {daily.matches} match{daily.matches > 1 ? "s" : ""} à la table · {daily.picks} pronostic{daily.picks > 1 ? "s" : ""}
                {daily.strong ? ` dont ${daily.strong} en confiance forte` : ""}
              </span>
              <span className="mt-0.5 block text-xs font-semibold text-accent">Voir le billet ›</span>
            </button>
            <button type="button" onClick={seen} className="inline-flex size-11 shrink-0 items-center justify-center text-ink-3" aria-label="Fermer la notification">
              <X className="size-4" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
