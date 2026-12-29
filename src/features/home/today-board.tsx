"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { FlipScore } from "@/components/ui/flip-score";
import { TeamCrest } from "@/components/ui/team-crest";
import type { LiveBoardDto, LiveMatchDto } from "@/server/services/live";
import { liveLabel } from "@/features/live/labels";
import { Scorers } from "@/features/live/scorers";
import { cn } from "@/lib/cn";
import type { Glance } from "@/server/services/glance";

const TIME = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

/**
 * Matchs du jour façon tableau de scores : heure ou minute de jeu, score en direct, statut,
 * accès à la fiche et bouton « Analyser » pour les matchs à venir qui ont des cotes. Actualisé tout seul.
 */
export function TodayBoard({ initial, glance }: { initial: LiveBoardDto; glance: Record<string, Glance> }) {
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

  // carrousel : matchs en direct d'abord, puis à venir, puis terminés
  const rank = (m: LiveMatchDto) => (m.status === "LIVE" ? 0 : m.status === "SCHEDULED" ? 1 : 2);
  const list = [...board.matches].sort((x, y) => rank(x) - rank(y) || +new Date(x.kickoff) - +new Date(y.kickoff));
  return (
    <div>
      <ul className="no-scrollbar -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-2.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        {list.map((m) => (
          <Card key={m.id} m={m} g={glance[m.id]} />
        ))}
      </ul>
      {board.error && <p className="mt-2 px-1 text-[11px] text-warn">{board.error}</p>}
    </div>
  );
}

function Card({ m, g }: { m: LiveMatchDto; g?: Glance }) {
  const live = m.status === "LIVE";
  const done = m.status === "FINISHED";
  const h = m.homeScore, a = m.awayScore;
  const status = live ? liveLabel(m) : done ? "Terminé" : m.status === "POSTPONED" ? "Reporté" : m.status === "CANCELLED" ? "Annulé" : m.status === "UNCONFIRMED" ? "Fin ?" : TIME.format(new Date(m.kickoff));
  const probs = !live && !done ? g?.probs ?? null : null;
  const fav = probs ? (probs[0] >= probs[2] ? 0 : 2) : null;
  return (
    <li className="w-[168px] shrink-0 snap-start">
      <Link href={`/matches/${encodeURIComponent(m.id)}`} data-flash className={cn("flex h-full flex-col rounded-2xl border bg-surface p-3 active:bg-surface-2", g?.pick && !done ? "border-accent/30" : "border-line")}>
        <span className="flex items-center gap-1.5">
          <TeamCrest src={m.home.crest} short={m.home.short} name={m.home.name} />
          <TeamCrest src={m.away.crest} short={m.away.short} name={m.away.name} />
          <span className={cn("data ml-auto text-xs", live ? "font-bold text-neg" : "text-ink-3")}>{status}</span>
        </span>
        <span className="mt-2.5 space-y-0.5">
          <Team name={m.home.name} short={m.home.short} crest={null} score={h} bold={(done || live) && (h ?? 0) > (a ?? 0)} />
          <Team name={m.away.name} short={m.away.short} crest={null} score={a} bold={(done || live) && (a ?? 0) > (h ?? 0)} />
        </span>
        <span className="mt-auto pt-2.5">
          {probs && fav != null ? (
            <>
              <span className="flex h-1 gap-[2px]">
                <i className={cn("block rounded-full", fav === 0 ? "bg-ink" : "bg-ink-3")} style={{ flex: probs[0] }} />
                <i className="block rounded-full bg-line-strong" style={{ flex: probs[1] }} />
                <i className={cn("block rounded-full", fav === 2 ? "bg-ink" : "bg-ink-3")} style={{ flex: probs[2] }} />
              </span>
              <span className="mt-1.5 block truncate text-[11px] text-ink-3">
                {g?.pick ? <span className="font-medium text-accent">● {g.pick.label}</span> : `${fav === 0 ? m.home.short : m.away.short} ${Math.round(probs[fav]! * 100)} %`}
              </span>
            </>
          ) : (live || done) && m.goals.length > 0 ? (
            <Scorers goals={m.goals} />
          ) : null}
        </span>
      </Link>
    </li>
  );
}

function Team({ name, short, crest, score, bold }: { name: string; short: string; crest: string | null; score: number | null; bold: boolean }) {
  return (
    <span className="flex items-center gap-2">
      {crest && <TeamCrest src={crest} short={short} name={name} size="xs" />}
      <span className={cn("min-w-0 flex-1 truncate text-[13px]", bold ? "font-semibold text-ink" : "text-ink-2")}>{name}</span>
      <FlipScore value={score} className={cn("data w-4 text-right text-[13px]", bold ? "font-semibold text-ink" : "text-ink-2")} />
    </span>
  );
}
