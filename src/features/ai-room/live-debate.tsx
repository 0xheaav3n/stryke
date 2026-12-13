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
 */
export function LiveDebate({ debateId, initial, ...room }: Omit<RoomProps, "messages" | "proposals" | "live"> & { debateId: string; initial: LiveState }) {
  const router = useRouter();
  const [state, setState] = useState<LiveState>(initial);
  const running = state.status === "RUNNING";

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
          <p className="text-[11px] leading-snug text-ink-3">Le débat continue jusqu&apos;à la décision du Chairman. Les interventions s&apos;affichent au fur et à mesure.</p>
          <input type="hidden" name="debateId" value={debateId} />
          <button className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line-strong px-2.5 py-1.5 text-xs text-ink-2 hover:text-neg">
            <Square className="size-3" /> Arrêter
          </button>
        </form>
      )}
    </div>
  );
}
