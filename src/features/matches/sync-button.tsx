"use client";

import { useState, useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { syncProviderAction } from "@/server/actions/data";
import { cn } from "@/lib/cn";

export function SyncButton() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-2">
      {msg && <span className="text-[11px] text-ink-3" role="status">{msg}</span>}
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await syncProviderAction();
            setMsg(r.ok ? `${r.matches} matchs synchronisés` : `Échec : ${r.error}`);
          })
        }
        className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong px-3 py-1.5 text-xs text-ink-2 transition-colors hover:text-ink disabled:opacity-50"
      >
        <RefreshCw className={cn("size-3.5", pending && "animate-spin")} />
        Synchroniser
      </button>
    </div>
  );
}
