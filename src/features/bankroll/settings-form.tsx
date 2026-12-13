"use client";

import { useActionState } from "react";
import { updateSettingsAction, type ActionState } from "@/server/actions/bankroll";
import { cn } from "@/lib/cn";

export function SettingsForm({ initialCapital }: { initialCapital: number }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(updateSettingsAction, { ok: false, message: null });
  return (
    <form action={action} className="flex flex-col gap-2 sm:flex-row sm:items-end">
      <label className="block flex-1">
        <span className="mb-1 block text-xs text-ink-3">Capital initial (€)</span>
        <input name="initialCapital" defaultValue={String(initialCapital)} inputMode="decimal" className="field tabular" />
      </label>
      <button type="submit" disabled={pending} className="rounded-lg border border-line-strong px-4 py-2.5 text-sm text-ink-2 hover:text-ink disabled:opacity-60">
        Enregistrer
      </button>
      {state.message && <p role="status" className={cn("text-xs sm:hidden", state.ok ? "text-pos" : "text-neg")}>{state.message}</p>}
    </form>
  );
}
