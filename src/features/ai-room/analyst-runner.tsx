"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

/**
 * Analyse en préparation : la page demande au serveur de la réaliser (un seul appel à l'IA pour tous les matchs),
 * puis se recharge pour l'afficher. Si une autre page s'en occupe déjà, elle patiente.
 */
export function AnalystRunner({ debateId, matches }: { debateId: string; matches: number }) {
  const router = useRouter();
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let stop = false;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      for (let i = 0; i < 40 && !stop; i++) {
        try {
          const res = await fetch(`/api/lab/analyst/${debateId}`, { method: "POST", cache: "no-store" });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const r = (await res.json()) as { status: "done" | "busy" | "error"; error?: string };
          if (r.status !== "busy") {
            if (r.status === "error") setError(r.error ?? "Erreur pendant l'analyse.");
            router.refresh();
            return;
          }
        } catch {
          // fonction coupée ou réseau instable : l'analyse reprend au prochain essai
        }
        await sleep(8000);
      }
    })();
    return () => {
      stop = true;
    };
  }, [debateId, router]);

  return (
    <div className="rounded-2xl border border-accent/25 bg-surface p-4" aria-live="polite">
      <p className="flex items-center gap-2 text-sm font-medium">
        <Loader2 className="size-4 animate-spin text-accent" />
        L&apos;analyste étudie {matches} match{matches > 1 ? "s" : ""}…
      </p>
      <p className="mt-1 text-xs leading-relaxed text-ink-3">
        {error ??
          (seconds < 15
            ? "Mise à jour des cotes des bookmakers agréés en France et du dossier de chaque match."
            : seconds < 60
              ? "Lecture du dossier et composition du billet."
              : "Encore quelques secondes : l'IA gratuite peut être lente quand elle est très demandée.")}
        <span className="data ml-1 text-ink-2">{seconds} s</span>
      </p>
    </div>
  );
}
