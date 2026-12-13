"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check } from "lucide-react";
import { updateSettingsAction } from "@/server/actions/bankroll";
import { cn } from "@/lib/cn";

/** Capital initial, enregistré automatiquement dès que la saisie s'arrête (sans bouton). */
export function SettingsForm({ initialCapital }: { initialCapital: number }) {
  const [value, setValue] = useState(String(initialCapital));
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saved = useRef(String(initialCapital));

  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const save = (raw: string) => {
    const v = raw.replace(/\s/g, "").replace(",", ".");
    if (!v || v === saved.current) return;
    start(async () => {
      const fd = new FormData();
      fd.set("initialCapital", v);
      const r = await updateSettingsAction({ ok: false, message: null }, fd);
      if (r.ok) saved.current = v;
      setStatus({ ok: r.ok, message: r.message ?? "" });
    });
  };

  return (
    <div className="space-y-1.5">
      <label className="block">
        <span className="mb-1 block text-xs text-ink-3">Capital initial (€)</span>
        <input
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setStatus(null);
            if (timer.current) clearTimeout(timer.current);
            const next = e.target.value;
            timer.current = setTimeout(() => save(next), 900);
          }}
          onBlur={() => save(value)}
          inputMode="decimal"
          className="field tabular"
        />
      </label>
      <p role="status" className={cn("flex items-center gap-1 text-[11px]", status && !status.ok ? "text-neg" : "text-ink-3")}>
        {pending ? "Enregistrement…" : status ? (status.ok ? <><Check className="size-3 text-pos" /> Enregistré automatiquement</> : status.message) : "Enregistré automatiquement à chaque modification."}
      </p>
    </div>
  );
}
