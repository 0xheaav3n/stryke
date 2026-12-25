"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, X } from "lucide-react";
import { TeamCrest } from "@/components/ui/team-crest";
import { formatOdds } from "@/lib/format";
import { cn } from "@/lib/cn";
import { countdown, edge, formPoints, nextIndex, shouldAutoOpen, storyReasons, STORIES_SEEN_KEY, STORY_MS, type MatchStory, type StoryTeam } from "./stories-logic";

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
  const reasons = storyReasons(s);
  const ev = edge(s.pick);
  // sans prono du Lab : le favori devient le titre
  const fav = !s.pick && s.probs ? (s.probs[0] >= s.probs[2] ? { team: s.home, p: s.probs[0] } : { team: s.away, p: s.probs[2] }) : null;
  const headline = s.pick ? { eyebrow: "Le Lab voit", title: s.pick.label, p: s.pick.probability } : fav ? { eyebrow: "Le favori", title: `${fav.team.name} gagne`, p: fav.p } : null;
  return (
    <div className="relative flex h-full flex-col">
      {/* fond noir : chaque club en lumière douce derrière son écusson */}
      <div aria-hidden className="absolute inset-0 overflow-hidden bg-bg">
        <div className="absolute -left-24 top-10 size-80 rounded-full opacity-50 blur-[72px]" style={{ background: s.home.color }} />
        <div className="absolute -right-24 top-10 size-80 rounded-full opacity-45 blur-[72px]" style={{ background: s.away.color }} />
      </div>

      {/* le match, en petit */}
      <div className="relative px-6 pt-[calc(var(--safe-top)+6.5rem)] text-center">
        <div className="flex items-center justify-center gap-4">
          <TeamCrest src={s.home.crest} short={s.home.short} name={s.home.name} size="xl" className="size-16 drop-shadow-[0_8px_18px_rgba(0,0,0,0.6)] sm:size-16" />
          <div className="min-w-20">
            {s.score && (live || done) ? (
              <p className={cn("figure text-[28px] font-bold leading-none", live && "text-accent")}>
                {s.score[0]}<span className="mx-1 text-ink/50">–</span>{s.score[1]}
              </p>
            ) : (
              <p className="figure text-[28px] font-bold leading-none">{TIME.format(new Date(s.kickoff))}</p>
            )}
            <p className="mt-1 text-[11px] text-ink/70">{live ? (s.minute != null ? `${s.minute}e minute` : "en direct") : done ? "terminé" : when ?? "coup d'envoi"}</p>
          </div>
          <TeamCrest src={s.away.crest} short={s.away.short} name={s.away.name} size="xl" className="size-16 drop-shadow-[0_8px_18px_rgba(0,0,0,0.6)] sm:size-16" />
        </div>
        <p className="mt-3 text-[15px] font-semibold">
          {s.home.name} – {s.away.name}
        </p>
        <div className="mt-2 flex items-center justify-center gap-3">
          <Form t={s.home} />
          <span className="text-[10px] text-ink-3">forme</span>
          <Form t={s.away} />
        </div>
      </div>

      {/* le titre de la story : le prono du Lab, ou le favori */}
      <div className="relative flex flex-1 flex-col justify-center px-6">
        {headline ? (
          <>
            <p className={cn("text-[11px] font-semibold uppercase tracking-[0.16em]", s.pick ? "text-accent" : "text-ink-3")}>{headline.eyebrow}</p>
            <p className="mt-1.5 text-[34px] font-bold leading-[1.04] tracking-[-0.045em] text-balance">{headline.title}</p>
            {headline.p != null && (
              <>
                <div className="mt-3 flex items-end gap-4">
                  <p className={cn("figure text-5xl font-bold leading-[0.9]", s.pick ? "text-accent" : "text-ink")}>
                    {Math.round(headline.p * 100)}
                    <span className="text-2xl">%</span>
                  </p>
                  {s.pick && (
                    <p className="pb-1 text-[13px] text-ink-2">
                      cote <b className="data text-ink">{formatOdds(s.pick.odds)}</b>
                      {ev != null && ev > 0.005 && <> · valeur +{Math.round(ev * 100)} %</>}
                    </p>
                  )}
                </div>
                <div className="mt-3 h-1.5 rounded-full bg-white/10">
                  <div className={cn("h-full rounded-full", s.pick ? "bg-accent" : "bg-ink")} style={{ width: `${Math.round(headline.p * 100)}%` }} />
                </div>
              </>
            )}
          </>
        ) : (
          <FormHeadline s={s} />
        )}
        {reasons.length > 0 && (
          <ul className="mt-5 space-y-1.5 text-[13px] leading-snug text-ink/80">
            {reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        )}
      </div>

      <div className="relative space-y-3 px-5 pb-[calc(var(--safe-bottom)+1.25rem)]">
        {s.probs && (
          <div className="rounded-2xl border border-white/[0.07] bg-white/[0.06] p-3.5 backdrop-blur-md">
            <div className="flex h-[7px] gap-1">
              <i className="block rounded-full" style={{ flex: s.probs[0], background: s.home.color }} />
              <i className="block rounded-full bg-white/25" style={{ flex: s.probs[1] }} />
              <i className="block rounded-full" style={{ flex: s.probs[2], background: s.away.color }} />
            </div>
            <div className="data mt-2 flex justify-between text-[13px] font-semibold">
              <span>{Math.round(s.probs[0] * 100)} %</span>
              <span className="font-normal text-ink/60">nul {Math.round(s.probs[1] * 100)} %</span>
              <span>{Math.round(s.probs[2] * 100)} %</span>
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

/** Sans cote ni prono : la forme des deux équipes sert de titre. */
function FormHeadline({ s }: { s: MatchStory }) {
  if (!s.home.form || !s.away.form) return <p className="text-center text-sm text-ink-3">Pas encore de cotes pour ce match.</p>;
  const ph = formPoints(s.home.form), pa = formPoints(s.away.form);
  const max = s.home.form.length * 3;
  const best = ph === pa ? null : ph > pa ? s.home : s.away;
  return (
    <>
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-ink-3">La forme</p>
      <p className="mt-1.5 text-[34px] font-bold leading-[1.04] tracking-[-0.045em] text-balance">{best ? `${best.name} en meilleure forme` : "Deux équipes au même niveau"}</p>
      <div className="mt-4 space-y-2.5">
        {[{ t: s.home, p: ph }, { t: s.away, p: pa }].map(({ t, p }) => (
          <div key={t.name}>
            <div className="flex justify-between text-[13px]">
              <span className="font-medium">{t.name}</span>
              <span className="data text-ink-2">{p} pts sur {max}</span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-white/10">
              <div className="h-full rounded-full" style={{ width: `${(p / max) * 100}%`, background: t.color }} />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function Form({ t }: { t: StoryTeam }) {
  if (!t.form) return <span className="w-[92px]" />;
  return (
    <span className="flex gap-[3px]" aria-label={`Forme de ${t.name} : ${t.form}`}>
      {[...t.form].map((r, i) => (
        <i key={i} className={cn("grid size-4 place-items-center rounded text-[9px] font-bold not-italic text-bg", FORM_TONE[r])}>
          {r}
        </i>
      ))}
    </span>
  );
}
