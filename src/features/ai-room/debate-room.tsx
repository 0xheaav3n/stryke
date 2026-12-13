"use client";

import { memo, useCallback, useId, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChevronDown, CornerDownRight, Gavel, Layers, Pause, Play, RotateCcw, SkipBack, SkipForward } from "lucide-react";
import { AgentCharacter, SeatProps } from "./agent-character";
import { legPick } from "@/features/bankroll/combo";
import { formatOdds } from "@/lib/format";
import { cn } from "@/lib/cn";

export interface RoomAgent {
  id: string;
  name: string;
  accent: string;
}

export interface RoomMessage {
  id: string;
  agentId: string;
  round: number;
  stance: string;
  content: string;
  replyToAgentId: string | null;
  suggestionId: string | null;
}

export interface RoomProposal {
  id: string;
  kind: string;
  status: string;
  odds: number;
  legs: { matchLabel: string; market: string; selection: string; odds: number }[];
}

export interface RoomProps {
  title: string;
  subtitle: string;
  isStaticDemo: boolean;
  agents: RoomAgent[];
  messages: RoomMessage[];
  proposals: RoomProposal[];
  verdict: string | null;
  verdictLabel: string | null;
  /** Badge de provenance affiché en haut à droite (ex. « IA locale · qwen2.5:7b »). */
  engineLabel?: string;
  /** Débat en cours : la salle attend les interventions suivantes. */
  live?: { running: boolean; thinkingAgentId: string | null };
}

/* ------------------------------------------------------------------ géométrie de la salle */

/** Hauteur de la table (fraction de la scène). */
const TABLE_H = 0.27;
/** Bord arrière de la table (courbe), en fraction de hauteur, pour une position horizontale 0…1. */
function tableTop(xf: number) {
  const t = (xf * 400 + 10) / 420;
  const y = 46 * (1 - t) ** 2 - 8 * t * (1 - t) + 46 * t ** 2;
  return 1 - TABLE_H + (y / 160) * TABLE_H;
}

const SEATS: Record<string, { x: number; short: string; z: number }> = {
  SCOUT: { x: 0.105, short: "Scout", z: 3 },
  DATA_SCIENTIST: { x: 0.3, short: "Data", z: 2 },
  CHAIRMAN: { x: 0.5, short: "Chairman", z: 1 },
  QUANT: { x: 0.7, short: "Quant", z: 2 },
  CONTRARIAN: { x: 0.895, short: "Contra", z: 3 },
};
const SEAT_ORDER = ["SCOUT", "DATA_SCIENTIST", "CHAIRMAN", "QUANT", "CONTRARIAN"];
/** Enfoncement du personnage sous le bord de table. */
const SINK = 0.035;

const STANCE: Record<string, { label: string; cls: string }> = {
  OPENING: { label: "Analyse", cls: "border-line-strong bg-surface-3 text-ink-2" },
  PROPOSAL: { label: "Proposition", cls: "border-accent/35 bg-accent/10 text-accent" },
  SUPPORT: { label: "Soutien", cls: "border-pos/30 bg-pos/10 text-pos" },
  OBJECTION: { label: "Objection", cls: "border-neg/30 bg-neg/10 text-neg" },
  REVISION: { label: "Révision", cls: "border-line-strong bg-surface-3 text-ink" },
  MODERATION: { label: "Modération", cls: "border-line bg-surface-2 text-ink-3" },
  SYNTHESIS: { label: "Verdict", cls: "border-warn/30 bg-warn/10 text-warn" },
};
const stanceOf = (s: string) => STANCE[s] ?? STANCE.OPENING;

const TYPE_MS_PER_CHAR = 22;
const holdMs = (len: number) => Math.max(1900, len * 30);

const kindLabel = (p: RoomProposal) => (p.kind === "COMBO" ? `Combiné ×${p.legs.length}` : "Simple");

/* ------------------------------------------------------------------ composant principal */

export function DebateRoom({ title, subtitle, isStaticDemo, agents, messages, proposals, verdict, verdictLabel, engineLabel, live }: RoomProps) {
  const reduceMotion = !!useReducedMotion();
  const stageRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 360, h: 500 });
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const started = useRef(false);

  const durations = useMemo(
    () =>
      messages.map((m) => {
        const type = reduceMotion ? 0 : m.content.length * TYPE_MS_PER_CHAR;
        return { type, total: type + holdMs(m.content.length) };
      }),
    [messages, reduceMotion],
  );

  type Action = { t: "tick"; dt: number } | { t: "goto"; i: number } | { t: "finishTyping" };
  const [{ index, elapsed }, dispatch] = useReducer(
    (st: { index: number; elapsed: number }, a: Action) => {
      const n = messages.length;
      if (a.t === "goto") return { index: Math.max(0, Math.min(n, a.i)), elapsed: 0 };
      if (st.index < 0 || st.index >= n) return st;
      const d = durations[st.index];
      if (a.t === "finishTyping") return { ...st, elapsed: Math.max(st.elapsed, d.type) };
      const e = st.elapsed + a.dt;
      return e >= d.total ? { index: st.index + 1, elapsed: 0 } : { ...st, elapsed: e };
    },
    { index: -1, elapsed: 0 }, // -1 : pas commencé ; messages.length : verdict
  );

  const byId = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);
  const proposalById = useMemo(() => new Map(proposals.map((p) => [p.id, p])), [proposals]);
  const current = index >= 0 && index < messages.length ? messages[index] : null;
  const running = !!live?.running;
  const done = index >= messages.length && !running;
  /** En direct, toutes les interventions reçues ont été jouées : on attend la suivante. */
  const waiting = running && index >= messages.length;
  const thinkingId = waiting ? live?.thinkingAgentId ?? null : null;
  const isPlaying = playing && !done;
  const typeMs = current ? durations[index].type : 0;
  const totalMs = current ? durations[index].total : 0;
  const lastRound = messages.length ? messages[messages.length - 1].round : 0;

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Lancement automatique quand la salle devient visible
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting && !started.current) {
          started.current = true;
          dispatch({ t: "goto", i: 0 });
          setPlaying(true);
        }
      },
      { threshold: 0.45 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Horloge de lecture (requestAnimationFrame)
  const hasCurrent = !!current;
  useEffect(() => {
    if (!isPlaying || !hasCurrent) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      dispatch({ t: "tick", dt: (now - last) * speed });
      last = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, hasCurrent, speed]);

  const goTo = useCallback((i: number) => dispatch({ t: "goto", i }), []);

  const onBubbleTap = () => {
    if (!current) return;
    if (elapsed < typeMs) dispatch({ t: "finishTyping" });
    else goTo(index + 1);
  };

  const togglePlay = () => {
    if (done || index < 0) {
      started.current = true;
      goTo(0);
      setPlaying(true);
      return;
    }
    setPlaying((p) => !p);
  };

  // Proposition actuellement « sur la table »
  let onTable: RoomProposal | null = null;
  for (let i = done ? messages.length - 1 : index; i >= 0 && !onTable; i--) {
    const sid = messages[i]?.suggestionId;
    if (sid) onTable = proposalById.get(sid) ?? null;
  }
  const retained = done ? proposals.find((p) => p.status !== "REJECTED") ?? null : null;
  const boardProposal = done ? retained ?? onTable : onTable;

  // Géométrie
  const { w, h } = size;
  const charW = Math.min(156, w * 0.22);
  const charH = (charW * 160) / 140;
  const propsH = (charW * 56) / 140;
  const seatBottom = (x: number) => (tableTop(x) + SINK) * h;
  const focusId = current?.agentId ?? thinkingId;
  const speakerSeat = focusId ? SEATS[focusId] ?? SEATS.CHAIRMAN : SEATS.CHAIRMAN;
  const speakerX = speakerSeat.x * w;
  const headTop = seatBottom(speakerSeat.x) - charH + charW * 0.18;
  const bubbleW = Math.min(340, w - 16);
  const bubbleLeft = Math.max(8, Math.min(w - bubbleW - 8, speakerX - bubbleW / 2));
  const tailLeft = Math.max(18, Math.min(bubbleW - 18, speakerX - bubbleLeft));
  const bubbleBottom = h - headTop + 8;

  const visibleText = current ? current.content.slice(0, typeMs ? Math.floor((elapsed / typeMs) * current.content.length) : current.content.length) : "";
  const typing = current ? elapsed < typeMs : false;
  const round = current?.round ?? (done ? lastRound : 1);
  const speaker = current ? byId.get(current.agentId) : null;
  const replyAgent = current?.replyToAgentId ? byId.get(current.replyToAgentId) : null;
  const bubbleProposal = current?.suggestionId ? proposalById.get(current.suggestionId) ?? null : null;
  const glow = speaker?.accent ?? (done ? (verdict === "OPPORTUNITY" ? "#3DD68C" : "#a1a1aa") : "#C5F368");

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface">
      {/* ---------- Scène ---------- */}
      <div ref={stageRef} className="relative h-[500px] select-none overflow-hidden bg-[#0a0b0e] sm:h-[540px] lg:h-[560px]">
        <RoomDecor />

        {/* Faisceaux des suspensions */}
        <div aria-hidden className="pointer-events-none absolute inset-0 z-[1] mix-blend-screen">
          {[0.3, 0.7].map((x) => (
            <div key={x} className="absolute top-0 h-[78%]" style={{ left: `${x * 100 - 17}%`, width: "34%" }}>
              <div className="absolute left-1/2 top-0 h-1 w-10 -translate-x-1/2 rounded-b bg-[#3a3328]" />
              <div className="absolute left-1/2 top-1 h-px w-8 -translate-x-1/2 bg-[#ffe6b8] shadow-[0_0_12px_4px_rgba(255,220,160,0.45)]" />
              <div
                className="h-full w-full"
                style={{ clipPath: "polygon(44% 0, 56% 0, 100% 100%, 0 100%)", background: "linear-gradient(180deg, rgba(255,226,180,0.13), rgba(255,226,180,0.03) 70%, transparent)" }}
              />
            </div>
          ))}
        </div>

        {/* Écran suspendu : la proposition sur la table */}
        <Board title={title} round={round} done={done} started={index >= 0} proposal={boardProposal} retained={retained} verdict={verdict} lastRound={lastRound} />

        {/* Projecteur sur l'orateur */}
        <motion.div
          aria-hidden
          className="pointer-events-none absolute top-0 z-[2] h-full"
          style={{ width: w * 0.6 }}
          animate={{ x: speakerX - w * 0.3, opacity: current ? 1 : 0.35 }}
          transition={{ type: "spring", stiffness: 90, damping: 20 }}
        >
          <div className="h-full w-full" style={{ background: `radial-gradient(38% 50% at 50% 66%, ${glow}30, transparent 75%)`, transition: "background 400ms" }} />
        </motion.div>

        {/* En-tête de scène */}
        <div className="absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-2 bg-gradient-to-b from-black/70 to-transparent p-3 pb-6 sm:p-4 sm:pb-6">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{title}</p>
            <p className="truncate text-[11px] text-ink-3">{subtitle}</p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            {isStaticDemo ? (
              <span className="rounded-md border border-warn/30 bg-warn/10 px-1.5 py-0.5 text-[10px] font-medium text-warn backdrop-blur">Exemple statique · pas une IA</span>
            ) : engineLabel ? (
              <span className="flex items-center gap-1 rounded-md border border-line-strong bg-surface-2/80 px-1.5 py-0.5 text-[10px] font-medium text-ink-2 backdrop-blur">
                {running && <span className="room-glow size-1.5 rounded-full bg-neg" />}
                {running ? "En direct · " : ""}
                {engineLabel}
              </span>
            ) : null}
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={done ? "done" : waiting ? `w${lastRound}` : `r${round}-${index < 0}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2 }}
                className="tabular rounded-full border border-line-strong bg-surface-2/80 px-2 py-0.5 text-[10px] text-ink-2 backdrop-blur"
              >
                {done ? `Débat clos · ${lastRound} tour${lastRound > 1 ? "s" : ""}` : waiting ? `Tour ${Math.max(1, lastRound)} · en cours` : index < 0 ? "En attente" : `Tour ${round}`}
              </motion.span>
            </AnimatePresence>
          </div>
        </div>

        {/* Personnages */}
        {SEAT_ORDER.map((id, i) => {
          const a = byId.get(id);
          if (!a) return null;
          const seat = SEATS[id];
          const isSpeaker = current?.agentId === id;
          const addressed = (!!current && current.replyToAgentId === id && !isSpeaker) || thinkingId === id;
          const lookAt = focusId && focusId !== id ? Math.max(-1, Math.min(1, (speakerSeat.x - seat.x) * 3)) : 0;
          const dim = !!focusId && !isSpeaker && !addressed;
          return (
            <motion.div
              key={id}
              className="absolute"
              style={{ width: charW, left: seat.x * w - charW / 2, top: seatBottom(seat.x) - charH, zIndex: seat.z + 2 }}
              animate={{ opacity: dim ? 0.72 : 1, filter: dim ? "brightness(0.78) saturate(0.8)" : "brightness(1) saturate(1)" }}
              transition={{ duration: 0.4 }}
            >
              <AgentCharacter id={id} accent={a.accent} speaking={isSpeaker && typing} addressed={addressed} lookAt={lookAt} blinkDelay={i * 1.3} reduceMotion={reduceMotion} />
            </motion.div>
          );
        })}

        {/* Table */}
        <Table glow={glow} />

        {/* Accessoires sur la table */}
        {SEAT_ORDER.map((id) => {
          const a = byId.get(id);
          if (!a) return null;
          const seat = SEATS[id];
          const isSpeaker = current?.agentId === id;
          return (
            <div
              key={`props-${id}`}
              className="pointer-events-none absolute z-[12]"
              style={{ width: charW, left: seat.x * w - charW / 2, top: (tableTop(seat.x) + 0.03) * h - (propsH * 46) / 56 }}
            >
              <SeatProps id={id} accent={a.accent} speaking={isSpeaker && typing} reduceMotion={reduceMotion} />
            </div>
          );
        })}

        {/* Plaques nominatives */}
        {SEAT_ORDER.map((id) => {
          const a = byId.get(id);
          if (!a) return null;
          const seat = SEATS[id];
          const active = current?.agentId === id;
          return (
            <div key={`plate-${id}`} className="absolute z-[14] -translate-x-1/2" style={{ left: seat.x * w, top: (tableTop(seat.x) + 0.03) * h + propsH * 0.2 + 2 }}>
              <span
                className={cn(
                  "flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider shadow-[0_4px_12px_-4px_rgba(0,0,0,0.8)] transition-colors sm:text-[10px]",
                  active ? "border-line-strong bg-surface-3 text-ink" : "border-line bg-[#121316]/90 text-ink-3",
                )}
              >
                <span className="size-1.5 rounded-full" style={{ background: a.accent, boxShadow: active ? `0 0 6px ${a.accent}` : undefined }} />
                <span className="sm:hidden">{seat.short}</span>
                <span className="hidden sm:inline">{a.name}</span>
              </span>
            </div>
          );
        })}

        {/* Verdict final, au-dessus du Chairman */}
        <AnimatePresence>
          {done && verdictLabel && (
            <motion.div
              key="verdict"
              className="absolute left-1/2 z-30 w-[min(20rem,calc(100%-2rem))] -translate-x-1/2"
              style={{ bottom: h - (seatBottom(0.5) - charH + charW * 0.18) + 10 }}
              initial={{ opacity: 0, y: 12, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ type: "spring", stiffness: 300, damping: 26 }}
            >
              <div className="rounded-2xl border border-line-strong bg-surface-2/95 px-4 py-3 text-center shadow-[0_18px_40px_-12px_rgba(0,0,0,0.85)] backdrop-blur-md">
                <p className="flex items-center justify-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-ink-3">
                  <Gavel className="size-3.5 text-ink-2" /> Verdict du Chairman
                </p>
                <p className={cn("mt-1 text-base font-semibold", verdict === "OPPORTUNITY" ? "text-pos" : verdict === "INCONCLUSIVE" || verdict === "SUSPENDED" ? "text-warn" : "text-ink")}>{verdictLabel}</p>
                {retained && (
                  <p className="tabular mt-1 text-xs text-ink-2">
                    {kindLabel(retained)} · cote {formatOdds(retained.odds)}
                  </p>
                )}
                <p className="mt-1 text-[11px] leading-snug text-ink-3">Rien n&apos;est enregistré sans votre validation.</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Bulle de l'orateur */}
        <AnimatePresence>
          {current && speaker && (
            <motion.button
              type="button"
              key={current.id}
              onClick={onBubbleTap}
              aria-live="polite"
              className="absolute z-30 text-left"
              style={{ width: bubbleW, left: bubbleLeft, bottom: bubbleBottom, transformOrigin: `${tailLeft}px 100%` }}
              initial={{ opacity: 0, scale: 0.85, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: -6, transition: { duration: 0.18 } }}
              transition={{ type: "spring", stiffness: 420, damping: 30 }}
            >
              <div className="relative rounded-2xl border bg-surface-2/95 p-3 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)] backdrop-blur-md" style={{ borderColor: `${speaker.accent}66` }}>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: speaker.accent }}>
                    {speaker.name}
                  </span>
                  <span className={cn("rounded border px-1 py-px text-[10px] font-medium", stanceOf(current.stance).cls)}>{stanceOf(current.stance).label}</span>
                  {replyAgent && (
                    <span className="flex items-center gap-0.5 text-[10px] text-ink-3">
                      <CornerDownRight className="size-3" /> {replyAgent.name}
                    </span>
                  )}
                </div>
                <p className="mt-1.5 whitespace-pre-line text-[13px] leading-snug text-ink sm:text-sm">
                  {visibleText}
                  {typing && <span className="room-caret ml-0.5 inline-block h-3.5 w-[2px] translate-y-0.5 bg-ink-2" />}
                  <span className="invisible">{current.content.slice(visibleText.length)}</span>
                </p>
                {bubbleProposal && (
                  <span className="tabular mt-2 flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface-3/70 px-2 py-1 text-[11px] text-ink-2">
                    <Layers className="size-3.5 shrink-0" style={{ color: speaker.accent }} />
                    <span className="shrink-0 whitespace-nowrap font-medium text-ink">{kindLabel(bubbleProposal)}</span>
                    <span className="min-w-0 truncate">{bubbleProposal.legs.map((l) => legPick(l.matchLabel, l.market, l.selection)).join(" + ")}</span>
                    <span className="ml-auto shrink-0 font-semibold text-ink">@{formatOdds(bubbleProposal.odds)}</span>
                  </span>
                )}
                <span aria-hidden className="absolute -bottom-[7px] size-3 rotate-45 border-b border-r bg-surface-2" style={{ left: tailLeft - 6, borderColor: `${speaker.accent}66` }} />
              </div>
            </motion.button>
          )}
        </AnimatePresence>

        {/* Agent en train de rédiger (débat en direct) */}
        <AnimatePresence>
          {thinkingId && SEATS[thinkingId] && (
            <motion.div
              key={`thinking-${thinkingId}-${messages.length}`}
              className="absolute z-30 -translate-x-1/2"
              style={{ left: SEATS[thinkingId].x * w, bottom: h - (seatBottom(SEATS[thinkingId].x) - charH + charW * 0.18) + 8 }}
              initial={{ opacity: 0, y: 6, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ type: "spring", stiffness: 380, damping: 28 }}
            >
              <div className="relative flex items-center gap-2 whitespace-nowrap rounded-full border bg-surface-2/95 px-3 py-1.5 text-[11px] text-ink-2 shadow-[0_10px_30px_-10px_rgba(0,0,0,0.8)] backdrop-blur" style={{ borderColor: `${byId.get(thinkingId)?.accent ?? "#a1a1aa"}66` }}>
                <span className="font-semibold uppercase tracking-wide" style={{ color: byId.get(thinkingId)?.accent }}>
                  {SEATS[thinkingId].short}
                </span>
                réfléchit
                <span className="flex gap-0.5" aria-hidden>
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="room-dot size-1 rounded-full bg-ink-2" style={{ animationDelay: `${i * 0.18}s` }} />
                  ))}
                </span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {index < 0 && !running && (
          <button type="button" onClick={togglePlay} className="absolute left-1/2 top-[40%] z-30 -translate-x-1/2 rounded-full border border-line-strong bg-surface-2/90 px-4 py-2 text-xs font-medium backdrop-blur">
            <Play className="mr-1.5 inline size-3.5" /> Lancer le débat
          </button>
        )}
      </div>

      {/* ---------- Commandes ---------- */}
      <div className="border-t border-line px-3 py-3 sm:px-4">
        <div className="flex" style={{ gap: messages.length > 30 ? 1 : 4 }} role="list" aria-label="Progression du débat">
          {messages.map((m, i) => {
            const a = byId.get(m.agentId);
            const fill = i < index || done ? 1 : i === index && totalMs ? Math.min(1, elapsed / totalMs) : 0;
            const newRound = i > 0 && messages[i - 1].round !== m.round;
            return (
              <button
                key={m.id}
                role="listitem"
                aria-label={`Intervention ${i + 1}, tour ${m.round} : ${a?.name}`}
                onClick={() => goTo(i)}
                className={cn("group h-5 flex-1 py-2", newRound && "ml-1.5")}
              >
                <span className="block h-1 overflow-hidden rounded-full bg-surface-3 transition-transform group-hover:scale-y-150">
                  <span className="block h-full rounded-full" style={{ width: `${fill * 100}%`, background: a?.accent ?? "#a1a1aa" }} />
                </span>
              </button>
            );
          })}
        </div>
        <div className="mt-1 flex items-center justify-between">
          <p className="tabular text-[11px] text-ink-3">
            {done ? `Débat terminé${lastRound > 1 ? ` · ${lastRound} tours` : ""}` : waiting ? `En direct · ${messages.length} intervention${messages.length > 1 ? "s" : ""} reçue${messages.length > 1 ? "s" : ""}` : index < 0 ? `${messages.length} interventions${lastRound > 1 ? ` · ${lastRound} tours` : ""}` : `${index + 1} / ${messages.length} · Tour ${round}`}
          </p>
          <div className="flex items-center gap-1">
            <IconBtn label="Précédent" onClick={() => goTo(Math.max(0, index - 1))} disabled={index <= 0}>
              <SkipBack className="size-4" />
            </IconBtn>
            <button
              type="button"
              onClick={togglePlay}
              aria-label={done ? "Revoir" : isPlaying ? "Pause" : "Lecture"}
              className="grid size-10 place-items-center rounded-full bg-accent text-bg transition-transform active:scale-95"
            >
              {done ? <RotateCcw className="size-4" /> : isPlaying ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
            </button>
            <IconBtn label="Suivant" onClick={() => goTo(index + 1)} disabled={done}>
              <SkipForward className="size-4" />
            </IconBtn>
            <button
              type="button"
              onClick={() => setSpeed((s) => (s === 1 ? 1.5 : s === 1.5 ? 2 : 1))}
              className="tabular ml-1 w-11 rounded-lg border border-line-strong py-1.5 text-[11px] text-ink-2 hover:text-ink"
              aria-label="Vitesse de lecture"
            >
              {speed}×
            </button>
          </div>
        </div>
      </div>

      {/* ---------- Transcription ---------- */}
      <details className="group border-t border-line">
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-xs text-ink-2 hover:text-ink">
          Transcription complète
          <ChevronDown className="size-4 transition-transform group-open:rotate-180" />
        </summary>
        <ol className="space-y-1 px-2 pb-3">
          {messages.map((m, i) => {
            const a = byId.get(m.agentId);
            const p = m.suggestionId ? proposalById.get(m.suggestionId) : null;
            return (
              <li key={m.id}>
                {(i === 0 || messages[i - 1].round !== m.round) && <p className="px-2 pb-1 pt-2 text-[10px] font-medium uppercase tracking-[0.14em] text-ink-3">Tour {m.round}</p>}
                <button
                  type="button"
                  onClick={() => {
                    goTo(i);
                    setPlaying(false);
                  }}
                  className={cn("flex w-full gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-surface-2", i === index && "bg-surface-2")}
                >
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full" style={{ background: a?.accent }} />
                  <span className="min-w-0">
                    <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: a?.accent }}>
                      {a?.name}
                    </span>
                    <span className="ml-1.5 text-[10px] text-ink-3">{stanceOf(m.stance).label}</span>
                    <span className="mt-0.5 block whitespace-pre-line text-xs leading-relaxed text-ink-2">{m.content}</span>
                    {p && (
                      <span className="tabular mt-1 block text-[11px] text-ink-3">
                        ↳ {kindLabel(p)} @{formatOdds(p.odds)}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </details>
    </div>
  );
}

/* ------------------------------------------------------------------ écran suspendu */

function Board({
  title,
  round,
  done,
  started,
  proposal,
  retained,
  verdict,
  lastRound,
}: {
  title: string;
  round: number;
  done: boolean;
  started: boolean;
  proposal: RoomProposal | null;
  retained: RoomProposal | null;
  verdict: string | null;
  lastRound: number;
}) {
  const state = done ? (retained ? "retained" : proposal ? "rejected" : "none") : proposal ? "table" : "idle";
  const tone = state === "retained" ? "#3DD68C" : state === "rejected" || state === "none" ? "#6c7079" : "#C5F368";
  return (
    <div className="absolute left-1/2 top-[58px] z-[3] w-[min(88%,440px)] -translate-x-1/2 sm:top-[64px]">
      {/* câbles */}
      <div aria-hidden className="absolute -top-[64px] left-[18%] h-[64px] w-px bg-gradient-to-b from-transparent to-[#2b2e35]" />
      <div aria-hidden className="absolute -top-[64px] right-[18%] h-[64px] w-px bg-gradient-to-b from-transparent to-[#2b2e35]" />
      <div
        className="relative overflow-hidden rounded-xl border bg-[#07090d]/95 px-3 py-2.5 shadow-[0_20px_40px_-18px_rgba(0,0,0,0.9)]"
        style={{ borderColor: `${tone}55`, boxShadow: `0 0 0 1px #00000080, 0 0 28px -8px ${tone}66` }}
      >
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.05]" style={{ background: "repeating-linear-gradient(0deg, #fff 0 1px, transparent 1px 3px)" }} />
        <div className="relative flex items-center justify-between gap-2 text-[9px] font-semibold uppercase tracking-[0.16em]">
          <span className="flex items-center gap-1.5" style={{ color: tone }}>
            <span className={cn("size-1.5 rounded-full", state === "table" && "room-glow")} style={{ background: tone }} />
            {state === "idle" ? (started ? "Analyse en cours" : "Salle prête") : state === "table" ? "Sur la table" : state === "retained" ? "Retenu · à valider par vous" : "Aucun pari retenu"}
          </span>
          <span className="tabular text-ink-3">{done ? `${lastRound} tours` : started ? `Tour ${round}` : ""}</span>
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${state}-${proposal?.id ?? "none"}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.25 }}
            className="relative mt-1.5"
          >
            {proposal && state !== "none" ? (
              <div className="flex items-end gap-3">
                <ul className="min-w-0 flex-1 space-y-0.5">
                  {proposal.legs.slice(0, 4).map((l, i) => (
                    <li key={i} className={cn("flex items-baseline gap-1.5 text-[11px] leading-tight", state === "rejected" && "text-ink-3 line-through")}>
                      <span className="truncate font-medium text-ink">{legPick(l.matchLabel, l.market, l.selection)}</span>
                      <span className="hidden truncate text-ink-3 sm:inline">{l.matchLabel}</span>
                      <span className="data ml-auto shrink-0 text-ink-2">{formatOdds(l.odds)}</span>
                    </li>
                  ))}
                </ul>
                <div className="shrink-0 border-l border-line pl-3 text-right">
                  <p className="text-[9px] uppercase tracking-wider text-ink-3">{kindLabel(proposal)}</p>
                  <p className="data text-lg font-semibold leading-none" style={{ color: state === "rejected" ? "#77818a" : "#f3f5f4" }}>
                    {formatOdds(proposal.odds)}
                  </p>
                </div>
              </div>
            ) : (
              <p className="truncate text-[12px] text-ink-2">
                {state === "none" ? (verdict === "SUSPENDED" ? "Analyse suspendue en attente d'une information : rien n'est proposé." : verdict === "INCONCLUSIVE" ? "Pas de consensus : rien n'est proposé." : "Le Chairman n'a retenu aucun pari.") : title}
              </p>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ décor : baie vitrée sur un stade de nuit */

const RoomDecor = memo(function RoomDecor() {
  const u = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {/* mur */}
      <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, #0b0d11 0%, #101217 52%, #0c0d10 70%)" }} />
      {/* baie vitrée */}
      <svg className="absolute inset-x-0 top-0 h-[52%] w-full" viewBox="0 0 800 240" preserveAspectRatio="xMidYMax slice">
        <defs>
          <linearGradient id={`${u}sky`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#05070c" />
            <stop offset="0.7" stopColor="#0d1526" />
            <stop offset="1" stopColor="#15213a" />
          </linearGradient>
          <radialGradient id={`${u}flood`} cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#fff6dc" stopOpacity="0.9" />
            <stop offset="0.25" stopColor="#ffe9b0" stopOpacity="0.35" />
            <stop offset="1" stopColor="#ffe9b0" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`${u}pitch`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1d5a32" />
            <stop offset="1" stopColor="#123d22" />
          </linearGradient>
          <linearGradient id={`${u}glass`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0.05" />
            <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.62" stopColor="#fff" stopOpacity="0.035" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <pattern id={`${u}crowd`} width="6" height="5" patternUnits="userSpaceOnUse">
            <circle cx="1.5" cy="1.5" r="0.9" fill="#3a4766" />
            <circle cx="4.5" cy="3.8" r="0.9" fill="#2a3550" />
          </pattern>
        </defs>
        <rect width="800" height="240" fill={`url(#${u}sky)`} />
        {/* étoiles */}
        <g fill="#fff" opacity="0.5">
          <circle cx="70" cy="30" r="0.8" />
          <circle cx="210" cy="18" r="0.6" />
          <circle cx="330" cy="40" r="0.7" />
          <circle cx="520" cy="22" r="0.6" />
          <circle cx="640" cy="36" r="0.8" />
          <circle cx="745" cy="16" r="0.6" />
        </g>
        {/* tribunes */}
        <path d="M0 150 Q400 92 800 150 L800 240 L0 240 Z" fill="#141b2c" />
        <path d="M0 158 Q400 104 800 158 L800 240 L0 240 Z" fill={`url(#${u}crowd)`} opacity="0.9" />
        <path d="M0 150 Q400 92 800 150" fill="none" stroke="#2b3a5e" strokeWidth="2" />
        <path d="M0 176 Q400 130 800 176" fill="none" stroke="#0d1220" strokeWidth="3" />
        {/* pelouse */}
        <path d="M70 240 L210 182 Q400 168 590 182 L730 240 Z" fill={`url(#${u}pitch)`} />
        <g stroke="#ffffff" strokeOpacity="0.18" fill="none" strokeWidth="1.2">
          <path d="M140 240 L230 186 M660 240 L570 186" opacity="0.6" />
          <path d="M400 172 L400 240" />
          <ellipse cx="400" cy="206" rx="46" ry="10" />
        </g>
        <path d="M210 182 Q400 168 590 182" fill="none" stroke="#fff" strokeOpacity="0.25" />
        {/* projecteurs */}
        {[110, 690].map((x) => (
          <g key={x}>
            <path d={`M${x} 60 L${x - 2} 150 L${x + 2} 150 Z`} fill="#1c2335" />
            <rect x={x - 16} y="48" width="32" height="14" rx="2" fill="#fff8e3" />
            <circle className="room-glow" cx={x} cy="55" r="70" fill={`url(#${u}flood)`} />
          </g>
        ))}
        {/* reflets de la vitre + montants */}
        <rect width="800" height="240" fill={`url(#${u}glass)`} />
        <g fill="#0c0e12">
          <rect x="196" width="8" height="240" />
          <rect x="396" width="8" height="240" />
          <rect x="596" width="8" height="240" />
          <rect y="0" width="800" height="10" />
          <rect y="232" width="800" height="8" />
        </g>
      </svg>
      {/* lame de lumière au pied de la vitre */}
      <div className="absolute inset-x-0 top-[52%] h-px bg-[#2a2e37]" />
      <div className="absolute inset-x-0 top-[52%] h-10" style={{ background: "linear-gradient(180deg, rgba(197,243,104,0.05), transparent)" }} />
      {/* lambris */}
      <div
        className="absolute inset-x-0 top-[52%] h-[28%]"
        style={{ background: "repeating-linear-gradient(90deg, rgba(255,255,255,0.025) 0 1px, transparent 1px 22px)" }}
      />
      {/* vignettage */}
      <div className="absolute inset-0" style={{ background: "radial-gradient(120% 90% at 50% 45%, transparent 55%, rgba(0,0,0,0.55) 100%)" }} />
    </div>
  );
});

/* ------------------------------------------------------------------ table */

const Table = memo(function Table({ glow }: { glow: string }) {
  const u = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 z-10" style={{ height: `${TABLE_H * 100}%` }}>
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 400 160" preserveAspectRatio="none">
        <defs>
          <linearGradient id={`${u}tableTop`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#24211e" />
            <stop offset="0.35" stopColor="#1a1816" />
            <stop offset="1" stopColor="#0e0d0c" />
          </linearGradient>
          <radialGradient id={`${u}tableSheen`} cx="0.5" cy="0.15" r="0.6">
            <stop offset="0" stopColor="#ffe2b4" stopOpacity="0.12" />
            <stop offset="1" stopColor="#ffe2b4" stopOpacity="0" />
          </radialGradient>
        </defs>
        <path d="M-10 46 Q200 -4 410 46 L410 160 L-10 160 Z" fill={`url(#${u}tableTop)`} />
        <path d="M-10 46 Q200 -4 410 46 L410 160 L-10 160 Z" fill={`url(#${u}tableSheen)`} />
        {/* veinage du bois */}
        <g stroke="#ffffff" strokeOpacity="0.025" fill="none" vectorEffect="non-scaling-stroke">
          <path d="M-10 70 Q200 24 410 70" vectorEffect="non-scaling-stroke" />
          <path d="M-10 96 Q200 54 410 96" vectorEffect="non-scaling-stroke" />
          <path d="M-10 124 Q200 88 410 124" vectorEffect="non-scaling-stroke" />
        </g>
        {/* liseré lumineux, couleur de l'orateur */}
        <path d="M-10 46 Q200 -4 410 46" fill="none" stroke={glow} strokeOpacity="0.85" strokeWidth="1.5" vectorEffect="non-scaling-stroke" style={{ transition: "stroke 500ms" }} />
        <path d="M-10 46 Q200 -4 410 46" fill="none" stroke={glow} strokeOpacity="0.25" strokeWidth="7" vectorEffect="non-scaling-stroke" style={{ transition: "stroke 500ms" }} />
      </svg>
      {/* incrustation : terrain stylisé au centre de la table */}
      <svg className="absolute bottom-2 left-1/2 w-[min(320px,62%)] -translate-x-1/2" viewBox="0 0 300 60">
        <g fill="none" stroke={glow} strokeOpacity="0.28" strokeWidth="1.2" style={{ transition: "stroke 500ms" }}>
          <path d="M55 4 L245 4 L292 56 L8 56 Z" />
          <path d="M150 4 L150 56" />
          <ellipse cx="150" cy="30" rx="30" ry="9" />
          <path d="M43 18 L70 18 L64 42 L28 42" />
          <path d="M257 18 L230 18 L236 42 L272 42" />
        </g>
        <circle cx="150" cy="30" r="2" fill={glow} fillOpacity="0.6" style={{ transition: "fill 500ms" }} />
      </svg>
    </div>
  );
});

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} disabled={disabled} className="grid size-9 place-items-center rounded-full text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-30">
      {children}
    </button>
  );
}
