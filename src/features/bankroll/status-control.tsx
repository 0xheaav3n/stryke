"use client";

import { useRef, useTransition } from "react";
import { updateBetStatusAction } from "@/server/actions/bankroll";
import { BET_STATUSES, BET_STATUS_LABEL, type BetStatus } from "./constants";
import { cn } from "@/lib/cn";

const TONE: Record<BetStatus, string> = {
  PENDING: "text-accent border-accent/30 bg-accent/10",
  WON: "text-pos border-pos/30 bg-pos/10",
  LOST: "text-neg border-neg/30 bg-neg/10",
  VOID: "text-ink-2 border-line-strong bg-surface-2",
  CANCELLED: "text-ink-3 border-line bg-surface-2",
};

/** Changement de résultat d'un pari (enregistré dès la sélection). */
export function StatusControl({ betId, status }: { betId: string; status: BetStatus }) {
  const ref = useRef<HTMLFormElement>(null);
  const [pending, start] = useTransition();
  return (
    <form ref={ref} action={(fd) => start(() => updateBetStatusAction(fd))}>
      <input type="hidden" name="betId" value={betId} />
      <select
        name="status"
        defaultValue={status}
        key={status}
        aria-label="Résultat du pari"
        disabled={pending}
        onChange={() => ref.current?.requestSubmit()}
        className={cn("rounded-md border px-1.5 py-1 text-[11px] font-medium outline-none disabled:opacity-50", TONE[status])}
      >
        {BET_STATUSES.map((s) => (
          <option key={s} value={s}>{BET_STATUS_LABEL[s]}</option>
        ))}
      </select>
    </form>
  );
}
