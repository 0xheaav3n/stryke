"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { ensureDailyAction } from "@/server/actions/ai-room";

/** À l'ouverture du Lab : lance le pronostic du jour s'il manque, puis recharge la page pour suivre la discussion. */
export function AutoDaily() {
  const router = useRouter();
  const done = useRef(false);
  const [state, setState] = useState<"checking" | "idle" | string>("checking");
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    ensureDailyAction()
      .then((r) => {
        if (r.started) router.refresh();
        setState(r.started ? "idle" : r.reason ?? "idle");
      })
      .catch(() => setState("idle"));
  }, [router]);
  if (state === "idle") return null;
  if (state === "checking")
    return (
      <p className="flex items-center gap-2 text-xs text-ink-3">
        <Loader2 className="size-3.5 animate-spin" /> Préparation du pronostic du jour…
      </p>
    );
  return <p className="text-xs text-ink-3">{state}</p>;
}
