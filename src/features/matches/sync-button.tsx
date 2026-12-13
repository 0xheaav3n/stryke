"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { finishSyncAction, startSyncAction, syncStepAction } from "@/server/actions/data";
import { cn } from "@/lib/cn";

const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));

/** Synchronisation pas à pas, avec progression et pauses imposées par la limite de l'API (10 requêtes/min). */
export function SyncButton() {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const run = async () => {
    setRunning(true);
    setMsg("Préparation…");
    try {
      const plan = await startSyncAction();
      if (!plan.ok) {
        setMsg(`Échec : ${plan.error}`);
        return;
      }
      const notes = [...plan.notes];
      let matches = 0;
      let failed: string | null = null;
      for (let i = 0; i < plan.steps.length && !failed; i++) {
        let attempts = 0;
        for (;;) {
          setMsg(`Synchronisation ${i + 1}/${plan.steps.length}…`);
          const r = await syncStepAction(plan.steps[i]);
          if (r.ok) {
            matches += r.matches;
            if (r.note) notes.push(r.note);
            if (r.cooldown) {
              for (let s = r.cooldown; s > 0; s--) {
                setMsg(`Pause imposée par l'API (${s} s)…`);
                await sleep(1);
              }
            }
            break;
          }
          if (r.retryAfter && attempts++ < 3) {
            for (let s = r.retryAfter; s > 0; s--) {
              setMsg(`Limite de l'API atteinte, reprise dans ${s} s…`);
              await sleep(1);
            }
            continue;
          }
          failed = r.error;
          break;
        }
      }
      await finishSyncAction({ logId: plan.logId, ok: !failed, matches, notes: failed ? [failed, ...notes] : notes });
      setMsg(failed ? `Échec : ${failed}` : "Synchronisation terminée");
      router.refresh();
    } catch (e) {
      setMsg(`Échec : ${e instanceof Error ? e.message : "erreur réseau"}`);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      {msg && (
        <span className="text-[11px] text-ink-3" role="status">
          {msg}
        </span>
      )}
      <button
        type="button"
        disabled={running}
        onClick={run}
        className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong px-3 py-1.5 text-xs text-ink-2 transition-colors hover:text-ink disabled:opacity-50"
      >
        <RefreshCw className={cn("size-3.5", running && "animate-spin")} />
        Synchroniser
      </button>
    </div>
  );
}
