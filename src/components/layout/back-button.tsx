"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/cn";

const KEY = "stryke-in-app";

/** Note qu'on a changé de page dans l'application (dans cet onglet) : le bouton retour peut alors revenir en arrière. */
export function NavTracker() {
  const pathname = usePathname();
  useEffect(() => {
    const first = sessionStorage.getItem(`${KEY}-first`);
    if (first === null) sessionStorage.setItem(`${KEY}-first`, pathname);
    else if (first !== pathname) sessionStorage.setItem(KEY, "1");
  }, [pathname]);
  return null;
}

/**
 * Retour à l'écran précédent tel qu'on l'a laissé (jour, championnat, filtres) ; ouvert directement depuis un lien
 * (aucune page précédente dans l'application) : la page de repli.
 */
export function BackButton({ fallback, label, className }: { fallback: string; label: string; className?: string }) {
  const router = useRouter();
  return (
    <a
      href={fallback}
      aria-label={label}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        if (sessionStorage.getItem(KEY) === "1" && window.history.length > 1) router.back();
        else router.push(fallback);
      }}
      className={cn("grid place-items-center rounded-full bg-black/35 text-ink backdrop-blur-sm hover:bg-black/50", className)}
    >
      <ArrowLeft className="size-4" />
    </a>
  );
}
