"use client";

import { useState, useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { collectNowAction } from "@/server/actions/news";
import { cn } from "@/lib/cn";

export function CollectButton() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await collectNowAction();
            setMsg(`${r.ok} source(s) ont répondu, ${r.failed} en échec · ${r.inserted} nouvelle(s) actualité(s)`);
          })
        }
        className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-2 text-xs font-medium text-ink-2 hover:text-ink disabled:opacity-60"
      >
        <RefreshCw className={cn("size-3.5", pending && "animate-spin")} />
        {pending ? "Collecte…" : "Collecter maintenant"}
      </button>
      {msg && <p className="text-[11px] text-ink-3">{msg}</p>}
    </div>
  );
}
