"use client";

import { useActionState } from "react";
import { Lock } from "lucide-react";
import { loginAction, type LoginState } from "@/server/actions/auth";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, { error: null });
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="next" value={next} />
      <label className="block text-xs text-ink-3" htmlFor="password">
        Code d&apos;accès
      </label>
      <div className="relative">
        <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
        <input id="password" name="password" type="password" autoComplete="current-password" autoFocus required className="field pl-9" />
      </div>
      {state.error && <p className="text-xs text-neg" role="alert">{state.error}</p>}
      <button disabled={pending} className="w-full rounded-lg bg-accent px-3 py-2.5 text-sm font-semibold text-bg transition-opacity hover:opacity-90 disabled:opacity-60">
        {pending ? "Vérification…" : "Entrer"}
      </button>
    </form>
  );
}
