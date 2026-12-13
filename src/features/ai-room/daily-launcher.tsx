"use client";

import { useActionState, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { startDailyAction, type StartDebateState } from "@/server/actions/ai-room";
import { cn } from "@/lib/cn";

const SCOPES = [
  { id: "today", label: "Aujourd'hui" },
  { id: "tomorrow", label: "Demain" },
  { id: "48h", label: "48 h" },
  { id: "week", label: "7 jours" },
] as const;

/** Un bouton : l'application choisit les matchs avec cotes, les agents en discutent brièvement, le Chairman sort 3 options. */
export function DailyLauncher({ disabledReason }: { disabledReason: string | null }) {
  const [state, action, pending] = useActionState<StartDebateState, FormData>(startDailyAction, { ok: false, message: null });
  const [scope, setScope] = useState<(typeof SCOPES)[number]["id"]>("today");
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="scope" value={scope} />
      <div className="flex gap-2" role="radiogroup" aria-label="Période">
        {SCOPES.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={scope === s.id}
            onClick={() => setScope(s.id)}
            className={cn("flex-1 rounded-lg border px-3 py-2 text-xs font-medium transition-colors", scope === s.id ? "border-accent bg-accent/15 text-ink" : "border-line-strong text-ink-2 hover:text-ink")}
          >
            {s.label}
          </button>
        ))}
      </div>
      <button
        type="submit"
        disabled={pending || !!disabledReason}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3.5 text-sm font-semibold text-bg transition-opacity disabled:opacity-40"
      >
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
        Lancer l&apos;analyse
      </button>
      {(disabledReason || state.message) && (
        <p role="status" className={cn("text-xs", state.ok ? "text-pos" : "text-ink-3")}>
          {disabledReason ?? state.message}
        </p>
      )}
    </form>
  );
}
