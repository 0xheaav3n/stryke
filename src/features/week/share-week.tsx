"use client";

import { useState } from "react";
import { Loader2, Share2 } from "lucide-react";

/** Partage l'image du bilan (avec ou sans les montants) : feuille de partage du téléphone, sinon téléchargement. */
export function ShareWeek({ monday }: { monday: string }) {
  const [hide, setHide] = useState(false);
  const [busy, setBusy] = useState(false);
  const share = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/bilan-image?w=${monday}${hide ? "&hide=1" : ""}`);
      const blob = await res.blob();
      const file = new File([blob], `bilan-${monday}.png`, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: "Mon bilan de la semaine" });
      else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }
    } catch {
      // partage annulé
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      <button type="button" onClick={share} disabled={busy} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent text-sm font-semibold text-bg disabled:opacity-60">
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Share2 className="size-4" aria-hidden />} Partager l&apos;image
      </button>
      <label className="flex min-h-10 items-center justify-center gap-2 text-xs text-ink-3">
        <input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} className="size-4 accent-[var(--color-accent)]" />
        Masquer les montants (seulement les %)
      </label>
    </div>
  );
}
