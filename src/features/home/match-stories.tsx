"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, X } from "lucide-react";
import { TeamCrest } from "@/components/ui/team-crest";
import { formatOdds } from "@/lib/format";
import { cn } from "@/lib/cn";
import { countdown, nextIndex, shouldAutoOpen, STORIES_SEEN_KEY, STORY_MS, type MatchStory, type StoryTeam } from "./stories-logic";

const TIME = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const FORM_TONE: Record<string, string> = { V: "bg-pos", N: "bg-ink-3", D: "bg-neg" };

/**
 * Stories du jour : bulles des matchs en haut de l'accueil, et plein écran façon Instagram.
 * Elles s'ouvrent seules à la première ouverture du jour (après la cinématique), une seule fois.
 * Toucher à droite : suivant · à gauche : précédent · appui long : pause · glisser vers le bas : fermer.
 */
export function MatchStories({ stories, today, now }: { stories: MatchStory[]; today: string; now: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const [seen, setSeen] = useState(true);

  const show = useCallback(
    (i: number) => {
      setOpen(i);
      setSeen(true);
      try {
        localStorage.setItem(STORIES_SEEN_KEY, today);
      } catch {
        /* navigation privée */
      }
    },
    [today],
  );

  // première ouverture du jour : dès que la cinématique d'ouverture est finie
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(STORIES_SEEN_KEY);
    } catch {
      return;
    }
    const fresh = shouldAutoOpen(stored, today, stories.length);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture du stockage local, disponible seulement dans le navigateur
    setSeen(!fresh);
    if (!fresh) return;
    const html = document.documentElement;
    const start = () => window.setTimeout(() => show(0), 350);
    if (html.classList.contains("opening-done")) {
      const t = start();
      return () => clearTimeout(t);
    }
    let t: number | undefined;
    const obs = new MutationObserver(() => {
      if (html.classList.contains("opening-done")) {
        obs.disconnect();
        t = start();
      }
    });
    obs.observe(html, { attributes: true, attributeFilter: ["class"] });
    return () => {
      obs.disconnect();
      if (t) clearTimeout(t);
    };
  }, [today, stories.length, show]);

  if (!stories.length) return null;
  return (
    <>
      <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" aria-label="Stories des matchs du jour">
        {stories.map((s, i) => {
          const live = s.status === "LIVE";
          return (
            <button key={s.id} type="button" onClick={() => show(i)} className="flex w-[68px] shrink-0 flex-col items-center gap-1.5 active:scale-95" aria-label={`Story : ${s.home.name} – ${s.away.name}`}>
              <span
                className="grid size-[64px] place-items-center rounded-full p-[2.5px]"
                style={{
                  background: live
                    ? "conic-gradient(var(--color-neg), #ff9d5d, var(--color-neg))"
                    : s.pick
                      ? "conic-gradient(var(--color-accent), var(--color-pos), var(--color-accent))"
                      : seen
                        ? "var(--color-line-strong)"
                        : "conic-gradient(var(--color-ink-2), var(--color-ink-3), var(--color-ink-2))",
                }}
              >
                <span className="relative grid size-full place-items-center overflow-hidden rounded-full bg-surface">
                  <span className="absolute inset-0 opacity-50" style={{ background: `linear-gradient(115deg, ${s.home.color} 0 48%, ${s.away.color} 52% 100%)` }} />
                  <span className="relative flex -space-x-2">
                    <TeamCrest src={s.home.crest} short={s.home.short} name={s.home.name} size="sm" className="drop-shadow" />
                    <TeamCrest src={s.away.crest} short={s.away.short} name={s.away.name} size="sm" className="drop-shadow" />
                  </span>
                </span>
              </span>
              <span className={cn("data w-full truncate text-center text-[11px]", live ? "font-semibold text-neg" : "text-ink-2")}>
                {live ? (s.minute != null ? `${s.minute}'` : "Direct") : s.status === "FINISHED" ? "Terminé" : TIME.format(new Date(s.kickoff))}
              </span>
            </button>
          );
        })}
      </div>
      {open != null && <Viewer stories={stories} start={open} now={now} onClose={() => setOpen(null)} />}
    </>
  );
}

function Viewer({ stories, start, now, onClose }: { stories: MatchStory[]; start: number; now: string; onClose: () => void }) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(start);
  const [paused, setPaused] = useState(false);
  const [dir, setDir] = useState(1);
  const press = useRef<{ x: number; y: number; t: number } | null>(null);
  const [drag, setDrag] = useState(0);

  const go = useCallback(
    (i: number) => {
      if (i < 0) return onClose();
      setDir(i >= index ? 1 : -1);
      setIndex(i);
    },
    [index, onClose],
  );

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") go(index + 1 < stories.length ? index + 1 : -1);
      if (e.key === "ArrowLeft") go(Math.max(0, index - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [go, index, onClose, stories.length]);

  const s = stories[index]!;
  return createPortal(
    <motion.div
      role="dialog"
      aria-modal
      aria-label="Stories des matchs du jour"
      className="fixed inset-0 z-[70] touch-none select-none bg-bg"
      initial={reduce ? false : { opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1 - Math.min(0.5, drag / 600), scale: 1, y: drag }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
      onPointerDown={(e) => {
        press.current = { x: e.clientX, y: e.clientY, t: Date.now() };
        setPaused(true);
      }}
      onPointerMove={(e) => {
        if (press.current) setDrag(Math.max(0, e.clientY - press.current.y));
      }}
      onPointerUp={(e) => {
        const p = press.current;
        press.current = null;
        setPaused(false);
        setDrag(0);
        if (!p) return;
        const dy = e.clientY - p.y, dx = e.clientX - p.x;
        if (dy > 110) return onClose();
        if (Math.abs(dx) > 60) return go(dx < 0 ? (index + 1 < stories.length ? index + 1 : -1) : Math.max(0, index - 1));
        if (Date.now() - p.t < 260 && Math.abs(dy) < 12) go(nextIndex(index, stories.length, e.clientX, window.innerWidth));
      }}
      onPointerCancel={() => {
        press.current = null;
        setPaused(false);
        setDrag(0);
      }}
    >
      <AnimatePresence initial={false} custom={dir}>
        <motion.div
          key={s.id}
          className="absolute inset-0"
          custom={dir}
          initial={reduce ? false : { opacity: 0, x: dir * 40 }}
          animate={{ opacity: 1, x: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, x: dir * -40 }}
          transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}
        >
          <Story s={s} now={new Date(now)} onOpen={() => router.push(`/matches/${encodeURIComponent(s.id)}`)} />
        </motion.div>
      </AnimatePresence>

      {/* barres de progression et fermeture */}
      <div className="absolute inset-x-0 top-0 z-10 px-3 pt-[calc(var(--safe-top)+0.6rem)]">
        <div className="flex gap-1">
          {stories.map((x, i) => (
            <span key={x.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/25">
              {i < index && <span className="block h-full w-full bg-white" />}
              {i === index && (
                <span
                  key={`${x.id}-${index}`}
                  className="block h-full origin-left bg-white"
                  style={{ animation: `story-fill ${STORY_MS}ms linear forwards`, animationPlayState: paused ? "paused" : "running" }}
                  onAnimationEnd={() => go(index + 1 < stories.length ? index + 1 : -1)}
                />
              )}
            </span>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between">
          <p className="text-[13px] font-semibold text-ink drop-shadow">
            {s.competition} <span className="font-normal text-ink/70">· {index + 1}/{stories.length}</span>
          </p>
          <button type="button" aria-label="Fermer les stories" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onClick={onClose} className="grid size-9 place-items-center rounded-full bg-black/30 text-ink backdrop-blur-sm">
            <X className="size-5" />
          </button>
        </div>
      </div>
    </motion.div>,
    document.body,
  );
}

function Story({ s, now, onOpen }: { s: MatchStory; now: Date; onOpen: () => void }) {
  const live = s.status === "LIVE";
  const done = s.status === "FINISHED";
  const when = countdown(new Date(s.kickoff), now);
  return (
    <div className="relative flex h-full flex-col">
      {/* fond noir : chaque club en lumière douce derrière son écusson */}
      <div aria-hidden className="absolute inset-0 overflow-hidden bg-bg">
        <div className="absolute -left-24 top-16 size-80 rounded-full opacity-50 blur-[72px]" style={{ background: s.home.color }} />
        <div className="absolute -right-24 top-16 size-80 rounded-full opacity-45 blur-[72px]" style={{ background: s.away.color }} />
      </div>
      <div className="relative flex flex-1 flex-col items-center justify-center px-6 pt-20 text-center">
        <div className="grid w-full max-w-sm grid-cols-2 gap-4">
          <Side t={s.home} />
          <Side t={s.away} />
        </div>
        <div className="mt-7">
          {s.score && (live || done) ? (
            <p className={cn("figure text-5xl font-bold tracking-tight", live && "text-accent")}>
              {s.score[0]}
              <span className="mx-2 text-ink/50">–</span>
              {s.score[1]}
            </p>
          ) : (
            <p className="figure text-[44px] font-bold leading-none tracking-[-0.04em]">{TIME.format(new Date(s.kickoff))}</p>
          )}
          <p className="mt-2 text-sm font-medium text-ink/75">{live ? (s.minute != null ? `${s.minute}e minute` : "En direct") : done ? "Terminé" : when ?? "Coup d'envoi"}</p>
        </div>
      </div>

      <div className="relative space-y-3 px-5 pb-[calc(var(--safe-bottom)+1.25rem)]">
        {s.probs && (
          <div className="rounded-2xl bg-black/35 p-4 backdrop-blur-md">
            <div className="flex h-2 gap-1">
              <i className="block rounded-full" style={{ flex: s.probs[0], background: s.home.color }} />
              <i className="block rounded-full bg-white/25" style={{ flex: s.probs[1] }} />
              <i className="block rounded-full" style={{ flex: s.probs[2], background: s.away.color }} />
            </div>
            <div className="data mt-2 flex justify-between text-sm font-semibold">
              <span>{Math.round(s.probs[0] * 100)} %</span>
              <span className="font-normal text-ink/60">nul {Math.round(s.probs[1] * 100)} %</span>
              <span>{Math.round(s.probs[2] * 100)} %</span>
            </div>
          </div>
        )}
        {s.pick && (
          <div className="rounded-2xl border border-accent/30 bg-black/45 p-4 backdrop-blur-md">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">Prono du Lab</p>
            <div className="mt-1 flex items-end justify-between gap-3">
              <p className="text-xl font-semibold leading-tight tracking-tight">{s.pick.label}</p>
              <p className="data shrink-0 text-right text-sm text-ink/70">
                {s.pick.probability != null && <span className="block text-2xl font-bold text-ink">{Math.round(s.pick.probability * 100)} %</span>}
                cote {formatOdds(s.pick.odds)}
              </p>
            </div>
          </div>
        )}
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={onOpen}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-ink text-sm font-semibold text-bg active:scale-[0.98]"
        >
          Voir le match <ArrowRight className="size-4" />
        </button>
      </div>
    </div>
  );
}

function Side({ t }: { t: StoryTeam }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-3">
      <TeamCrest src={t.crest} short={t.short} name={t.name} size="xl" className="size-24 drop-shadow-[0_10px_24px_rgba(0,0,0,0.6)] sm:size-24" />
      <p className="w-full text-lg font-semibold leading-tight">{t.name}</p>
      {t.form && (
        <span className="flex gap-1" aria-label={`Forme : ${t.form}`}>
          {[...t.form].map((r, i) => (
            <i key={i} className={cn("grid size-5 place-items-center rounded-md text-[10px] font-bold not-italic text-bg", FORM_TONE[r])}>
              {r}
            </i>
          ))}
        </span>
      )}
    </div>
  );
}
