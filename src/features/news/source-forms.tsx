"use client";

import { useActionState } from "react";
import { Plus, Link2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { addSourceAction, replaceSourceUrlAction, type SourceFormState } from "@/server/actions/news";

const initial: SourceFormState = { ok: false, message: null };

function Message({ state }: { state: SourceFormState }) {
  if (!state.message) return null;
  return (
    <p role="status" className={cn("text-xs", state.ok ? "text-pos" : "text-neg")}>
      {state.message}
    </p>
  );
}

/** Ajout d'une source : le flux est trouvé et lu réellement avant d'être accepté. */
export function AddSourceForm() {
  const [state, action, pending] = useActionState(addSourceAction, initial);
  return (
    <details className="rounded-2xl border border-line bg-surface" open={!!state.message && !state.ok}>
      <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-sm font-medium">
        <Plus className="size-4 text-accent" /> Ajouter une source
      </summary>
      <form action={action} className="space-y-3 border-t border-line p-4">
        <p className="text-xs leading-relaxed text-ink-3">
          Collez l&apos;adresse d&apos;un site (le flux est recherché automatiquement), d&apos;un flux RSS/Atom ou d&apos;une chaîne YouTube. La source n&apos;est
          ajoutée que si son flux répond réellement et contient des articles. Vérifiez que ses conditions d&apos;utilisation permettent une lecture
          automatisée.
        </p>
        <label className="block text-[11px] text-ink-3">
          Adresse
          <input name="url" required inputMode="url" placeholder="https://www.exemple-club.fr" className="field mt-1" />
        </label>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="block text-[11px] text-ink-3">
            Nom affiché (facultatif)
            <input name="name" maxLength={60} className="field mt-1" />
          </label>
          <label className="block text-[11px] text-ink-3">
            Type
            <select name="tier" defaultValue="PRESS" className="field mt-1">
              <option value="PRESS">Média</option>
              <option value="OFFICIAL">Source officielle (club, ligue) → niveau A</option>
              <option value="JOURNALIST">Journaliste</option>
            </select>
          </label>
          <label className="block text-[11px] text-ink-3">
            Langue
            <select name="language" defaultValue="fr" className="field mt-1">
              <option value="fr">Français</option>
              <option value="en">Anglais</option>
            </select>
          </label>
        </div>
        <Message state={state} />
        <button disabled={pending} className="rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-bg disabled:opacity-60">
          {pending ? "Vérification du flux…" : "Vérifier et ajouter"}
        </button>
      </form>
    </details>
  );
}

export function ReplaceUrlForm({ sourceId, current }: { sourceId: string; current: string }) {
  const [state, action, pending] = useActionState(replaceSourceUrlAction, initial);
  return (
    <details className="mt-2 pl-4">
      <summary className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-ink-3 hover:text-ink">
        <Link2 className="size-3" /> Changer l&apos;adresse du flux
      </summary>
      <form action={action} className="mt-2 space-y-2">
        <input type="hidden" name="sourceId" value={sourceId} />
        <input name="url" required inputMode="url" defaultValue={current} className="field text-xs" />
        <Message state={state} />
        <button disabled={pending} className="rounded-lg border border-line-strong px-2.5 py-1.5 text-[11px] text-ink-2 hover:text-ink disabled:opacity-60">
          {pending ? "Vérification…" : "Vérifier et remplacer"}
        </button>
      </form>
    </details>
  );
}
