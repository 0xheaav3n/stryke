"use client";

import { TeamCrest } from "@/components/ui/team-crest";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { ChevronRight, Clock3, Radio, TriangleAlert } from "lucide-react";
import type { LiveBoardDto, LiveMatchDto } from "@/server/services/live";
import { cn } from "@/lib/cn";
import { liveLabel } from "./labels";
import { Scorers } from "./scorers";

const TIME = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const href = (id: string) => `/matches/${encodeURIComponent(id)}`;

type Flash = Record<string, { side: "home" | "away"; until: number }>;

/**
 * Tableau du direct multi-matchs. Interroge /api/live à intervalle régulier (le serveur
 * limite lui-même les appels à la source) et met en évidence chaque but détecté.
 */
export function LiveBoard({ initial, compact = false }: { initial: LiveBoardDto; compact?: boolean }) {
  const [board, setBoard] = useState(initial);
  const [flash, setFlash] = useState<Flash>({});
  const [now, setNow] = useState(() => Date.now());
  const [fetching, setFetching] = useState(false);
  const prev = useRef(new Map(initial.matches.map((m) => [m.id, m])));

  const poll = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    setFetching(true);
    try {
      const res = await fetch("/api/live", { cache: "no-store" });
      if (!res.ok) return;
      const next = (await res.json()) as LiveBoardDto;
      const goals: Flash = {};
      for (const m of next.matches) {
        const before = prev.current.get(m.id);
        if (!before || m.homeScore == null || m.awayScore == null) continue;
        if ((before.homeScore ?? 0) < m.homeScore) goals[m.id] = { side: "home", until: Date.now() + 8000 };
        else if ((before.awayScore ?? 0) < m.awayScore) goals[m.id] = { side: "away", until: Date.now() + 8000 };
      }
      prev.current = new Map(next.matches.map((m) => [m.id, m]));
      if (Object.keys(goals).length) setFlash((f) => ({ ...f, ...goals }));
      setBoard(next);
    } catch {
      /* réseau indisponible : on réessaie au prochain tour */
    } finally {
      setFetching(false);
    }
  }, []);

  const hasLive = board.matches.some((m) => m.status === "LIVE");
  useEffect(() => {
    const first = setTimeout(poll, 400); // première actualisation juste après l'affichage
    const every = Math.max(20, board.intervalSeconds) * 1000 * (hasLive ? 1 : 2);
    const id = setInterval(poll, every);
    const onVisible = () => document.visibilityState === "visible" && poll();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(first);
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [poll, hasLive, board.intervalSeconds]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const live = board.matches.filter((m) => m.status === "LIVE");
  const upcoming = board.matches.filter((m) => m.status === "SCHEDULED");
  const done = board.matches.filter((m) => m.status !== "LIVE" && m.status !== "SCHEDULED");
  const age = board.refreshedAt ? Math.max(0, Math.round((now - new Date(board.refreshedAt).getTime()) / 1000)) : null;

  const freshness = (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-3">
      <span className={cn("inline-block size-1.5 rounded-full", board.error ? "bg-warn" : fetching ? "animate-pulse bg-accent" : "bg-accent/70")} />
      <span>Source : {board.isReal ? "ESPN · football-data.org" : "DEMO (fictif)"}</span>
      <span aria-hidden>·</span>
      <span className="tabular">{age == null ? "en attente de la première actualisation" : age < 5 ? "actualisé à l'instant" : `actualisé il y a ${age < 60 ? `${age} s` : `${Math.floor(age / 60)} min`}`}</span>
    </div>
  );

  if (compact) {
    return (
      <div className="space-y-3">
        {live.length ? (
          <div className="grid gap-2.5">{live.slice(0, 4).map((m) => <LiveCard key={m.id} m={m} flash={flash[m.id]} now={now} />)}</div>
        ) : (
          <p className="rounded-xl border border-dashed border-line-strong px-4 py-5 text-center text-sm text-ink-2">
            Aucun match en cours.{upcoming[0] ? <> Prochain coup d&apos;envoi à <span className="data text-ink">{TIME.format(new Date(upcoming[0].kickoff))}</span>.</> : null}
          </p>
        )}
        {upcoming.length > 0 && (
          <div className="-mx-1 divide-y divide-line">{upcoming.slice(0, live.length ? 2 : 4).map((m) => <UpcomingRow key={m.id} m={m} now={now} />)}</div>
        )}
        <div className="flex items-center justify-between gap-2">
          {freshness}
          <Link href="/live" className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-accent">
            Tout le direct <ChevronRight className="size-3.5" />
          </Link>
        </div>
        {board.error && <ErrorNote error={board.error} />}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 rounded-2xl border border-line bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        {freshness}
        <p className="text-[11px] text-ink-3">Actualisation automatique · {board.intervalSeconds} s</p>
      </div>
      {board.error && <ErrorNote error={board.error} />}

      <section aria-labelledby="live-now">
        <h2 id="live-now" className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <Radio className="size-4 text-accent" /> En direct
          <span className="data rounded-md bg-accent/12 px-1.5 py-0.5 text-[11px] text-accent">{live.length}</span>
        </h2>
        {live.length ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {live.map((m) => <LiveCard key={m.id} m={m} flash={flash[m.id]} now={now} />)}
          </div>
        ) : (
          <p className="rounded-2xl border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-2">
            Aucun match en cours pour les compétitions suivies. Cette page se met à jour toute seule dès le coup d&apos;envoi.
          </p>
        )}
      </section>

      {upcoming.length > 0 && (
        <section aria-labelledby="live-next">
          <h2 id="live-next" className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <Clock3 className="size-4 text-ink-2" /> À venir aujourd&apos;hui
            <span className="data text-[11px] text-ink-3">{upcoming.length}</span>
          </h2>
          <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
            {upcoming.map((m) => <UpcomingRow key={m.id} m={m} now={now} />)}
          </div>
        </section>
      )}

      {done.length > 0 && (
        <section aria-labelledby="live-done">
          <h2 id="live-done" className="mb-3 text-sm font-semibold">Terminés aujourd&apos;hui <span className="data text-[11px] text-ink-3">{done.length}</span></h2>
          <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
            {done.map((m) => <DoneRow key={m.id} m={m} />)}
          </div>
        </section>
      )}

      <p className="text-[11px] leading-relaxed text-ink-3">
        Scores, minute de jeu et buteurs fournis par ESPN (mis à jour environ toutes les minutes pendant un match), calendrier par
        football-data.org. Aucun pari n&apos;est placé.
      </p>
    </div>
  );
}

function ErrorNote({ error }: { error: string }) {
  return (
    <p className="flex items-start gap-2 rounded-xl border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-warn">
      <TriangleAlert className="mt-px size-3.5 shrink-0" /> Dernière actualisation impossible : {error}
    </p>
  );
}

function LiveCard({ m, flash, now }: { m: LiveMatchDto; flash?: { side: "home" | "away"; until: number }; now: number }) {
  const goal = flash && flash.until > now ? flash.side : null;
  const label = liveLabel(m);
  const showHt = m.htHome != null && m.htAway != null && m.livePhase !== "PAUSED";
  return (
    <Link
      href={href(m.id)}
      className="group relative block overflow-hidden rounded-2xl border border-accent/25 bg-surface p-3.5 transition-colors hover:border-accent/50"
    >
      <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/70 to-transparent" />
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <p className="truncate text-[11px] text-ink-3">{m.competition}</p>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 text-[11px] font-medium text-accent">
          <span className="relative flex size-1.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-70 motion-reduce:hidden" />
            <span className="relative inline-flex size-1.5 rounded-full bg-accent" />
          </span>
          <span className="data">{label}</span>
        </span>
      </div>
      <div className="space-y-1.5">
        <TeamLine name={m.home.name} short={m.home.short} crest={m.home.crest} score={m.homeScore} lead={(m.homeScore ?? 0) > (m.awayScore ?? 0)} goal={goal === "home"} />
        <TeamLine name={m.away.name} short={m.away.short} crest={m.away.crest} score={m.awayScore} lead={(m.awayScore ?? 0) > (m.homeScore ?? 0)} goal={goal === "away"} />
      </div>
      <Scorers goals={m.goals} className="mt-2" />
      {showHt && <p className="data mt-2 text-[10px] text-ink-3">MT {m.htHome}–{m.htAway}</p>}
      <AnimatePresence>
        {goal && (
          <motion.span
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            className="absolute bottom-3 right-3 rounded-md bg-accent px-2 py-0.5 font-display text-[11px] font-bold tracking-[0.2em] text-bg"
          >
            BUT
          </motion.span>
        )}
      </AnimatePresence>
    </Link>
  );
}

function TeamLine({ name, short, crest, score, lead, goal }: { name: string; short: string; crest: string | null; score: number | null; lead: boolean; goal: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5 rounded-lg px-1 transition-colors duration-700", goal && "bg-accent/15")}>
      <TeamCrest src={crest} short={short} name={name} size="md" />
      <span className={cn("min-w-0 flex-1 truncate text-sm", lead ? "font-semibold text-ink" : "text-ink-2")}>{name}</span>
      <motion.span key={score ?? "-"} initial={{ y: -6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className={cn("figure w-6 text-right text-xl font-semibold", lead ? "text-ink" : "text-ink-2")}>
        {score ?? "–"}
      </motion.span>
    </div>
  );
}

function UpcomingRow({ m, now }: { m: LiveMatchDto; now: number }) {
  const ko = new Date(m.kickoff);
  const late = ko.getTime() < now;
  return (
    <Link href={href(m.id)} className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-surface-2">
      <span className="w-12 shrink-0 text-center">
        <span className="data block text-sm font-medium text-ink">{TIME.format(ko)}</span>
        {late && <span className="block text-[9px] leading-tight text-warn">en attente</span>}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5 text-sm">
          <TeamCrest src={m.home.crest} short={m.home.short} name={m.home.name} size="xs" />
          <span className="truncate">{m.home.name}</span>
          <span className="text-ink-3">–</span>
          <TeamCrest src={m.away.crest} short={m.away.short} name={m.away.name} size="xs" />
          <span className="truncate">{m.away.name}</span>
        </span>
        <span className="block truncate text-[11px] text-ink-3">{m.competition}{m.hasOdds ? " · cotes réelles" : ""}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-ink-3" />
    </Link>
  );
}

function DoneRow({ m }: { m: LiveMatchDto }) {
  const unconfirmed = m.status === "UNCONFIRMED";
  const played = m.status === "FINISHED" || (unconfirmed && m.homeScore != null);
  return (
    <Link href={href(m.id)} className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-surface-2">
      <span className="w-12 shrink-0 text-center text-[10px] uppercase tracking-wide text-ink-3">{unconfirmed ? "Fin ?" : played ? "Fin" : m.status === "POSTPONED" ? "Reporté" : "Annulé"}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-sm">
          <TeamCrest src={m.home.crest} short={m.home.short} name={m.home.name} size="xs" />
          <span className={cn("min-w-0 flex-1 truncate", played && (m.homeScore ?? 0) > (m.awayScore ?? 0) ? "font-semibold" : "text-ink-2")}>{m.home.name}</span>
          <span className="data shrink-0 font-semibold">{played ? `${m.homeScore}–${m.awayScore}` : "–"}</span>
          <span className={cn("min-w-0 flex-1 truncate text-right", played && (m.awayScore ?? 0) > (m.homeScore ?? 0) ? "font-semibold" : "text-ink-2")}>{m.away.name}</span>
          <TeamCrest src={m.away.crest} short={m.away.short} name={m.away.name} size="xs" />
        </span>
        <Scorers goals={m.goals} className="mt-0.5" />
        <span className="block truncate text-[11px] text-ink-3">{m.competition}{unconfirmed ? " · dernier score connu, fin pas encore confirmée par la source" : ""}</span>
      </span>
    </Link>
  );
}
