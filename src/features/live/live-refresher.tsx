"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { LiveBoardDto } from "@/server/services/live";
import { liveSignature as sig } from "./labels";


/** Recharge la fiche du match quand la source signale un changement (score, minute, statut). */
export function LiveRefresher({ matchId, signature }: { matchId: string; signature: string }) {
  const router = useRouter();
  useEffect(() => {
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/live", { cache: "no-store" });
        if (!res.ok) return;
        const board = (await res.json()) as LiveBoardDto;
        const m = board.matches.find((x) => x.id === matchId);
        if (m && sig(m) !== signature) router.refresh();
      } catch {
        /* réessai au prochain tour */
      }
    };
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, [matchId, signature, router]);
  return null;
}

