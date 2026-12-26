"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ClipboardCheck, X } from "lucide-react";
import { DAILY_SEEN_EVENT, dailyPending } from "./daily-notice";

type Review = { ready: true; day: string; won: number; settled: number; played: number; missed: number } | { ready: false };
const SEEN = "stryke-review-seen";

/**
 * Prévient, une fois par jour, que le bilan du jour est prêt (dernier match terminé). « Voir le bilan » mène à la
 * carte du Lab, qui reste affichée jusqu'au billet suivant.
 */
export function ReviewNotice() {
  const router = useRouter();
  const [review, setReview] = useState<Review | null>(null);

  const check = useCallback(async () => {
    try {
      const res = await fetch("/api/lab/review", { cache: "no-store" });
      if (!res.ok) return;
      const r = (await res.json()) as Review;
      if (!r.ready || localStorage.getItem(SEEN) === r.day) return;
      // une seule notification à la fois : le billet d'abord
      const d = await fetch("/api/lab/daily", { cache: "no-store" }).then((x) => (x.ok ? x.json() : { ready: false }));
      if (!dailyPending(d)) setReview(r);
    } catch {
      /* hors ligne : on réessaiera au prochain retour */
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(check, 2500);
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(DAILY_SEEN_EVENT, check);
    // la fin du dernier match peut arriver pendant que l'application est ouverte
    const every = window.setInterval(() => document.visibilityState === "visible" && check(), 10 * 60_000);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(every);
      window.removeEventListener(DAILY_SEEN_EVENT, check);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [check]);

  const seen = () => {
    if (review?.ready) localStorage.setItem(SEEN, review.day);
    setReview(null);
  };
  const open = () => {
    seen();
    if (window.location.pathname === "/") document.getElementById("bilan-jour-titre")?.scrollIntoView({ behavior: "smooth", block: "start" });
    else router.push("/#bilan-jour-titre");
  };

  if (typeof document === "undefined" || !review) return null;
  return createPortal(
    <AnimatePresence>
      {review.ready && (
        <motion.div
          role="status"
          className="fixed inset-x-3 top-[max(12px,env(safe-area-inset-top))] z-[64] mx-auto max-w-md"
          initial={{ y: -80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -80, opacity: 0 }}
          transition={{ type: "spring", stiffness: 300, damping: 28 }}
        >
          <div className="flex items-center gap-3 rounded-2xl border border-accent/40 bg-surface/95 p-3 shadow-[0_12px_40px_rgba(0,0,0,0.5)] backdrop-blur-md">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">
              <ClipboardCheck className="size-5" aria-hidden />
            </span>
            <button type="button" onClick={open} className="min-w-0 flex-1 text-left">
              <span className="block text-sm font-semibold">Le bilan du Lab est prêt</span>
              <span className="block text-xs text-ink-2">
                {review.won}/{review.settled} prono{review.settled > 1 ? "s" : ""} du Lab passé{review.won > 1 ? "s" : ""}
                {review.played ? ` · ${review.played} jouée${review.played > 1 ? "s" : ""}` : ""}
                {review.missed ? ` · ${review.missed} gagnante${review.missed > 1 ? "s" : ""} non jouée${review.missed > 1 ? "s" : ""}` : ""}
              </span>
              <span className="mt-0.5 block text-xs font-semibold text-accent">Voir le bilan ›</span>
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
