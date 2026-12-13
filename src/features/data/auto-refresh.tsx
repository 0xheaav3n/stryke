"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Mise à jour silencieuse des données tant que l'application est ouverte : une petite étape par minute
 * (le serveur choisit quoi rafraîchir). Si des données ont changé, la page se met à jour sans rechargement.
 */
export function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    let stop = false;
    let running = false;
    const tick = async () => {
      if (stop || running || document.visibilityState !== "visible") return;
      running = true;
      try {
        const res = await fetch("/api/refresh", { method: "POST", cache: "no-store" });
        if (res.ok && !stop) {
          const r = (await res.json()) as { changed: boolean };
          // pas de mise à jour pendant une saisie (bulletin, formulaire)
          if (r.changed && !document.querySelector("form:focus-within")) router.refresh();
        }
      } catch {
        /* hors ligne : prochain essai à la minute suivante */
      } finally {
        running = false;
      }
    };
    const first = setTimeout(tick, 1500);
    const id = setInterval(tick, 60_000);
    const onVisible = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop = true;
      clearTimeout(first);
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router]);
  return null;
}
