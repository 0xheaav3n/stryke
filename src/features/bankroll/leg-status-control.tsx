"use client";

import { useRef, useTransition } from "react";
import { updateLegStatusAction } from "@/server/actions/bankroll";
import { LEG_STATUSES, type LegStatus } from "./combo";
import { BET_STATUS_LABEL } from "./constants";
import { cn } from "@/lib/cn";

const TONE: Record<LegStatus, string> = {
  PENDING: "text-accent border-accent/30 bg-accent/10",
  WON: "text-pos border-pos/30 bg-pos/10",
  LOST: "text-neg border-neg/30 bg-neg/10",
  VOID: "text-ink-2 border-line-strong bg-surface-2",
};

export function LegStatusControl({ legId, status }: { legId: string; status: LegStatus }) {
  const ref = useRef<HTMLFormElement>(null);
  const [pending, start] = useTransition();
  return (
    <form ref={ref} action={(fd) => start(() => updateLegStatusAction(fd))}>
      <input type="hidden" name="legId" value={legId} />
      <select
        name="status"
        defaultValue={status}
        key={status}
        aria-label="Résultat de la sélection"
        disabled={pending}
        onChange={() => ref.current?.requestSubmit()}
        className={cn("rounded-md border px-1 py-0.5 text-[10px] font-medium outline-none disabled:opacity-50", TONE[status])}
      >
        {LEG_STATUSES.map((s) => <option key={s} value={s}>{BET_STATUS_LABEL[s]}</option>)}
      </select>
    </form>
  );
}
