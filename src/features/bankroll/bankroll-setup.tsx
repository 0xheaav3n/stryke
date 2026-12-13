"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Wallet } from "lucide-react";
import { updateSettingsAction } from "@/server/actions/bankroll";
import { cn } from "@/lib/cn";

const PRESETS = [100, 250, 500, 1000, 2000];
const EUR = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

/**
 * Premier lancement : l'utilisateur choisit son capital fictif de départ. Il est enregistré en base,
 * ainsi que toute la suite (paris, résultats, courbe) : la progression est conservée d'une visite à l'autre.
 */
export function BankrollSetup() {
  const router = useRouter();
  const [amount, setAmount] = useState("500");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      const fd = new FormData();
      fd.set("initialCapital", amount.replace(/\s/g, "").replace(",", "."));
      const r = await updateSettingsAction({ ok: false, message: null }, fd);
      if (!r.ok) setError(r.message);
      else router.refresh();
    });

  return (
    <section className="rounded-2xl border border-accent/30 bg-accent/[0.06] p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent/15 text-accent">
          <Wallet className="size-4" />
        </span>
        <div className="min-w-0">
          <h2 className="font-semibold">Ta bankroll de départ</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-ink-2">
            Choisis le capital fictif avec lequel tu commences. Tes paris et ta progression sont ensuite enregistrés automatiquement. Aucun argent réel.
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {PRESETS.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setAmount(String(p))}
            className={cn(
              "data rounded-lg border px-3 py-2 text-sm transition-colors",
              Number(amount) === p ? "border-accent bg-accent/15 text-ink" : "border-line-strong text-ink-2 hover:text-ink",
            )}
          >
            {EUR.format(p)}
          </button>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <label className="relative flex-1">
          <span className="sr-only">Autre montant (€)</span>
          <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className="field tabular pr-8" aria-label="Capital de départ en euros" />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-ink-3">€</span>
        </label>
        <button type="button" onClick={submit} disabled={pending} className="rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-bg disabled:opacity-60">
          {pending ? "…" : "Commencer"}
        </button>
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-neg">{error}</p>}
    </section>
  );
}
