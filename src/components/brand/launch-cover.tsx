"use client";

import { useEffect } from "react";

/**
 * Application installée (écran d'accueil du téléphone) : quand elle passe en arrière-plan, le système garde une
 * capture du dernier écran et la remontre au relancement, avant que la page ne se recharge — on voyait donc
 * l'accueil, puis la cinématique d'ouverture. Juste avant la mise en arrière-plan, on couvre l'écran du fond de la
 * cinématique : la capture devient un écran sombre, et l'ouverture s'enchaîne sans flash. Au retour, le voile part
 * aussitôt. Dans un onglet de navigateur : rien.
 */
export function LaunchCover() {
  useEffect(() => {
    const installed =
      matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (!installed) return;
    const root = document.documentElement;
    const hide = () => root.classList.add("app-away");
    const sync = () => (document.visibilityState === "hidden" ? hide() : requestAnimationFrame(() => root.classList.remove("app-away")));
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", sync);
    };
  }, []);
  return <div aria-hidden className="launch-cover" />;
}
