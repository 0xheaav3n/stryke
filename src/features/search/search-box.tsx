"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2, Search, X } from "lucide-react";

/** Barre de recherche : les résultats suivent la frappe (après une courte pause). */
export function SearchBox({ initial }: { initial: string }) {
  const router = useRouter();
  const path = usePathname();
  const [q, setQ] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  // recherche en cours tant que la page n'affiche pas les résultats du texte tapé
  const busy = q.trim() !== initial.trim();
  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(() => router.replace(q.trim() ? `${path}?q=${encodeURIComponent(q.trim())}` : path, { scroll: false }), 280);
    return () => clearTimeout(t);
  }, [q, busy, path, router]);
  return (
    <form role="search" onSubmit={(e) => e.preventDefault()} className="relative">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
      <input
        ref={input}
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Match, équipe, joueur, ligue…"
        aria-label="Rechercher"
        className="field min-h-12 pl-10 pr-10 text-base"
        autoComplete="off"
        enterKeyHint="search"
      />
      {busy ? (
        <Loader2 className="absolute right-3.5 top-1/2 size-4 -translate-y-1/2 animate-spin text-ink-3" aria-hidden />
      ) : (
        q && (
          <button type="button" aria-label="Effacer" onClick={() => (setQ(""), input.current?.focus())} className="absolute right-1.5 top-1/2 grid size-9 -translate-y-1/2 place-items-center text-ink-3">
            <X className="size-4" />
          </button>
        )
      )}
    </form>
  );
}
