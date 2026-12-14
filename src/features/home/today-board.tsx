"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { TeamCrest } from "@/components/ui/team-crest";
import type { LiveBoardDto, LiveMatchDto } from "@/server/services/live";
import { liveLabel } from "@/features/live/labels";
import { Scorers } from "@/features/live/scorers";
import { cn } from "@/lib/cn";

const TIME = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

/**
 * Matchs du jour façon tableau de scores : heure ou minute de jeu, score en direct, statut,
 * accès à la fiche et bouton « Analyser » pour les matchs à venir qui ont des cotes. Actualisé tout seul.
 */
export function TodayBoard({ initial }: { initial: LiveBoardDto }) {
  const [board, setBoard] = useState(initial);
  const poll = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const res = await fetch("/api/live", { cache: "no-store" });
      if (res.ok) setBoard((await res.json()) as LiveBoardDto);
    } catch {
      /* réseau indisponible : nouvel essai au prochain tour */
    }
  }, []);
  const hasLive = board.matches.some((m) => m.status === "LIVE");
  useEffect(() => {
    const id = setInterval(poll, Math.max(20, board.intervalSeconds) * 1000 * (hasLive ? 1 : 3));
    const onVisible = () => document.visibilityState === "visible" && poll();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [poll, hasLive, board.intervalSeconds]);

  if (!board.matches.length)
    return <p className="rounded-2xl border border-dashed border-line-strong px-4 py-6 text-center text-sm text-ink-2">Aucun match aujourd&apos;hui dans les compétitions suivies.</p>;

  const groups = new Map<string, LiveMatchDto[]>();
  for (const m of board.matches) groups.set(m.competition, [...(groups.get(m.competition) ?? []), m]);
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface">
      {[...groups.entries()].map(([comp, list]) => (
        <div key={comp}>
          <p className="border-b border-line bg-surface-2/60 px-3.5 py-1.5 text-[11px] font-medium text-ink-2">{comp}</p>
          <ul className="divide-y divide-line">
            {list.map((m) => (
              <Row key={m.id} m={m} />
            ))}
          </ul>
        </div>
      ))}
      {board.error && <p className="border-t border-line px-3.5 py-2 text-[11px] text-warn">{board.error}</p>}
    </div>
  );
}

function Row({ m }: { m: LiveMatchDto }) {
  const live = m.status === "LIVE";
  const done = m.status === "FINISHED";
  const h = m.homeScore, a = m.awayScore;
  const status = live ? liveLabel(m) : done ? "Terminé" : m.status === "POSTPONED" ? "Reporté" : m.status === "CANCELLED" ? "Annulé" : m.status === "UNCONFIRMED" ? "Fin ?" : TIME.format(new Date(m.kickoff));
  return (
    <li className="flex items-center gap-2">
      <Link href={`/matches/${encodeURIComponent(m.id)}`} className="flex min-w-0 flex-1 items-center gap-3 px-3.5 py-2.5 active:bg-surface-2">
        <span className={cn("data w-12 shrink-0 text-center text-xs", live ? "font-semibold text-accent" : done ? "text-ink-3" : "text-ink")}>{status}</span>
        <span className="min-w-0 flex-1 space-y-1">
          <Team name={m.home.name} short={m.home.short} crest={m.home.crest} score={h} bold={(done || live) && (h ?? 0) > (a ?? 0)} />
          <Team name={m.away.name} short={m.away.short} crest={m.away.crest} score={a} bold={(done || live) && (a ?? 0) > (h ?? 0)} />
          {(live || done) && <Scorers goals={m.goals} className="pr-5 pt-0.5" />}
        </span>
      </Link>
      <span className="w-[4.5rem] shrink-0 pr-3 text-right">
        {m.status === "SCHEDULED" && m.hasOdds && (
          <Link href={`/lab?match=${encodeURIComponent(m.id)}`} className="inline-block rounded-md border border-accent/40 px-2 py-1 text-[11px] font-medium text-accent active:bg-accent/10">
            Analyser
          </Link>
        )}
      </span>
    </li>
  );
}

function Team({ name, short, crest, score, bold }: { name: string; short: string; crest: string | null; score: number | null; bold: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <TeamCrest src={crest} short={short} name={name} size="xs" />
      <span className={cn("min-w-0 flex-1 truncate text-[13px]", bold ? "font-semibold text-ink" : "text-ink-2")}>{name}</span>
      <span className={cn("data w-4 text-right text-[13px]", bold ? "font-semibold text-ink" : "text-ink-2")}>{score ?? ""}</span>
    </span>
  );
}
