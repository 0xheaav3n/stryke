"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Square } from "lucide-react";
import { DebateRoom, type RoomProps } from "./debate-room";
import { cancelDebateAction } from "@/server/actions/ai-room";

interface LiveState {
  status: string;
  thinkingAgentId: string | null;
  error: string | null;
  verdict: string | null;
  messages: RoomProps["messages"];
  proposals: RoomProps["proposals"];
}

/**
 * Salle en direct : interroge l'état du débat toutes les 2,5 s tant qu'il tourne,
 * puis recharge la page à la conclusion (résumé, suggestions, verdict).
 * `drive` (hébergement en ligne) : la page fait aussi avancer le débat, une intervention par requête,
 * et patiente quand le quota par minute du fournisseur d'IA est atteint.
 */
export function LiveDebate({ debateId, initial, drive = false, ...room }: Omit<RoomProps, "messages" | "proposals" | "live"> & { debateId: string; initial: LiveState; drive?: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<LiveState>(initial);
  const [pause, setPause] = useState<string | null>(null);
  const running = state.status === "RUNNING";

  useEffect(() => {
    if (!drive || !running) return;
    let stop = false;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      let failures = 0;
      while (!stop) {
        try {
          const res = await fetch(`/api/debates/${debateId}/advance`, { method: "POST", cache: "no-store" });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const r = (await res.json()) as { done: boolean; waitSeconds?: number; busy?: boolean; daily?: boolean };
          failures = 0;
          if (r.done) {
            setPause(null);
            router.refresh();
            return;
          }
          if (r.waitSeconds && r.waitSeconds > 1) {
            for (let s = r.waitSeconds; s > 0 && !stop; s--) {
              setPause(
                r.daily
                  ? `Quota du jour de l'IA gratuite atteint : nouvel essai dans ${s} s (l'analyse reprend seule dès que le quota se libère).`
                  : `Quota gratuit de l'IA atteint pour la minute : reprise dans ${s} s…`,
              );
              await sleep(1000);
            }
            setPause(null);
          } else if (r.busy) await sleep(3000);
        } catch {
          // fonction coupée ou réseau mobile instable : on réessaie après une courte pause
          failures++;
          setPause(failures >= 3 ? "Connexion difficile, nouvel essai…" : null);
          await sleep(Math.min(15, 2 * failures) * 1000);
        }
      }
    })();
    return () => {
      stop = true;
    };
  }, [debateId, drive, running, router]);

  useEffect(() => {
    if (!running) return;
    let stop = false;
    const tick = async () => {
      try {
        const res = await fetch(`/api/debates/${debateId}`, { cache: "no-store" });
        if (res.ok && !stop) {
          const next = (await res.json()) as LiveState;
          setState(next);
          if (next.status !== "RUNNING") router.refresh();
        }
      } catch {
        /* réseau local momentanément indisponible : on réessaie */
      }
    };
    const t = setInterval(tick, 2500);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [debateId, running, router]);

  return (
    <div className="space-y-2">
      <DebateRoom {...room} messages={state.messages} proposals={state.proposals} live={{ running, thinkingAgentId: state.thinkingAgentId }} />
      {running && (
        <form action={cancelDebateAction} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3 py-2">
          <p className="text-[11px] leading-snug text-ink-3">
            {pause ?? (drive ? "Gardez cette page ouverte : le débat avance tant qu'elle est affichée, jusqu'à la décision du Chairman." : "Le débat continue jusqu'à la décision du Chairman. Les interventions s'affichent au fur et à mesure.")}
          </p>
          <input type="hidden" name="debateId" value={debateId} />
          <button className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line-strong px-2.5 py-1.5 text-xs text-ink-2 hover:text-neg">
            <Square className="size-3" /> Arrêter
          </button>
        </form>
      )}
    </div>
  );
}
