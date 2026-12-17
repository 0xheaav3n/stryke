"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, FastForward, List, X } from "lucide-react";
import { ConsultantFace, type Consultant } from "./consultants";
import { TableThinking } from "./lab-motion";
import { AddPick } from "./add-pick";
import { StadiumBackdrop } from "./stadium-backdrop";
import { useCalmMotion } from "@/lib/use-calm-motion";
import { cn } from "@/lib/cn";
import type { ReportBet, TableMatch } from "@/server/agents/analyst-report";

/*
 * La fenêtre de la table : à chaque analyse, elle s'ouvre, les consultants prennent la parole match par match en
 * phrases simples, Oracle tranche, le pronostic peut être ajouté au pari d'un geste ; puis elle se referme.
 */

const EVENT = "lab:table";
/** Ouvre la fenêtre (rejouer un match, ou revoir toute la table). */
export const openTable = (debateId: string, matchId?: string) => window.dispatchEvent(new CustomEvent(EVENT, { detail: { debateId, matchId } }));

const HM = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const n2 = (x: number) => x.toFixed(2).replace(".", ",");
export const CONF_STYLE = {
  forte: { label: "Confiance forte", cls: "border-pos/50 bg-pos/10 text-pos" },
  moyenne: { label: "Confiance moyenne", cls: "border-accent/50 bg-accent/10 text-accent" },
  faible: { label: "Confiance faible", cls: "border-warn/50 bg-warn/10 text-warn" },
} as const;
export const PRICE_LABEL = { bonne: "bonne cote", juste: "cote juste", basse: "cote basse" } as const;

/** Cote d'un pronostic : « 2,10 », ou « ≥ 2,44 » quand aucune cote n'a été relevée (cote minimale à obtenir). */
export const oddsText = (b: Pick<ReportBet, "odds" | "unpriced">) => `${b.unpriced ? "≥ " : ""}${n2(b.odds)}`;
/** Sélection prête pour le bulletin. */
export const legOf = (m: Pick<TableMatch, "matchId" | "label" | "competition">, b: ReportBet) => ({
  matchId: m.matchId,
  matchLabel: m.label,
  competition: m.competition,
  market: b.market,
  selection: b.selection,
  odds: b.odds,
  ...(b.unpriced ? { check: true } : {}),
});
const ROLE: Record<string, string> = { SCOUT: "le terrain", DATA_SCIENTIST: "les stats", CONTRARIAN: "contre", QUANT: "le prix", CHAIRMAN: "tranche" };

const noop = () => () => {};

/**
 * Fenêtre ouverte, gardée hors de la page : si la page se recharge (fin de l'analyse, mise à jour des données), la
 * fenêtre reprend où elle en était. Elle ne se ferme que sur un geste de l'utilisateur.
 */
const OPEN_KEY = "stryke-table-open";
type OpenState = { id: string; only: string | null; cursor: number; view: "play" | "list" };
const readOpen = (): OpenState | null => {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(sessionStorage.getItem(OPEN_KEY) ?? "null") as OpenState | null;
  } catch {
    return null;
  }
};
const writeOpen = (s: OpenState | null) => {
  try {
    if (s) sessionStorage.setItem(OPEN_KEY, JSON.stringify(s));
    else sessionStorage.removeItem(OPEN_KEY);
  } catch {
    /* navigation privée : la fenêtre reste ouverte tant que la page n'est pas remplacée */
  }
};
type Step = { status: "done" | "busy" | "error"; error?: string; progress?: { done: number; total: number }; partial?: TableMatch[] };

export function TableWindow({
  debateId,
  running,
  initial,
  total,
  agents,
  title,
  autoOpen = running,
}: {
  debateId: string;
  running: boolean;
  initial: TableMatch[];
  total: number;
  agents: Consultant[];
  title: string;
  /** ouverte d'emblée (analyse lancée, ou arrivée depuis la notification du billet) */
  autoOpen?: boolean;
}) {
  const router = useRouter();
  const calm = useCalmMotion();
  // une fenêtre déjà ouverte sur cette analyse (avant un rechargement de la page) reprend telle quelle ; une analyse
  // qui démarre ne s'ouvre pas par-dessus une autre fenêtre ouverte
  const [saved] = useState(() => {
    const o = readOpen();
    return { mine: o?.id === debateId ? o : null, other: !!o && o.id !== debateId };
  });
  const [open, setOpen] = useState(!!saved.mine || (autoOpen && !saved.other));
  const [matches, setMatches] = useState<TableMatch[]>(initial);
  const [studied, setStudied] = useState(initial.length);
  const [liveState, setLive] = useState(running);
  // la page peut apprendre la fin avant la fenêtre : la fenêtre reste ouverte, seule la discussion s'arrête
  const live = liveState && running;
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<"play" | "list">(saved.mine?.view ?? (running || autoOpen ? "play" : "list"));
  const [only, setOnly] = useState<string | null>(saved.mine?.only ?? null);
  const [cursor, setCursor] = useState(saved.mine?.cursor ?? 0);
  // fenêtre reprise après un rechargement : le match en cours s'affiche d'un coup, pronostic compris
  const [beat, setBeat] = useState(saved.mine ? 99 : 0);
  const [fast, setFast] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [nowMs] = useState(() => Date.now());
  const mounted = useSyncExternalStore(noop, () => true, () => false);

  // ouverture à la demande (rejouer un match, revoir la table)
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ debateId: string; matchId?: string }>).detail;
      if (d?.debateId !== debateId) return;
      const id = d.matchId ?? null;
      setOnly(id);
      setView("play");
      setCursor(0);
      setBeat(0);
      setOpen(true);
    };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [debateId]);

  // pilote l'analyse en cours : une étape par appel, jusqu'au billet
  useEffect(() => {
    if (!running) return;
    let stop = false;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      let idle = 0;
      let known = new Set(initial.map((m) => m.ref));
      for (let i = 0; i < 600 && !stop && idle < 100; i++) {
        try {
          const res = await fetch(`/api/lab/analyst/${debateId}`, { method: "POST", cache: "no-store" });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const r = (await res.json()) as Step;
          const fresh = (r.partial ?? []).filter((p) => !known.has(p.ref));
          if (fresh.length) {
            known = new Set([...known, ...fresh.map((p) => p.ref)]);
            setMatches((m) => [...m, ...fresh.filter((p) => !m.some((x) => x.ref === p.ref))]);
          }
          if (r.progress) setStudied(r.progress.done);
          if (r.status === "done") {
            setLive(false);
            return;
          }
          if (r.status === "error") {
            setError(r.error ?? "Erreur pendant l'analyse.");
            setLive(false);
            return;
          }
          idle = fresh.length ? 0 : idle + 1;
          await sleep(fresh.length ? 400 : 6000);
        } catch {
          idle++;
          await sleep(8000);
        }
      }
    })();
    return () => {
      stop = true;
    };
    // `initial` ne sert qu'au départ de la boucle
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, debateId]);

  const queue = only ? matches.filter((m) => m.matchId === only) : matches;
  const cur = queue[cursor];
  const beats = cur ? cur.voices.length + 1 : 0;

  // la parole passe d'un consultant à l'autre ; au pronostic, la fenêtre attend l'utilisateur (« Match suivant »)
  useEffect(() => {
    if (!open || view !== "play" || !cur || calm || beat >= beats) return;
    const t = window.setTimeout(() => setBeat((b) => b + 1), (beat === 0 ? 500 : 1500) * (fast ? 0.35 : 1));
    return () => window.clearTimeout(t);
  }, [open, view, cur, beat, beats, calm, fast]);

  const next = () => {
    setCursor((c) => c + 1);
    setBeat(0);
  };

  useEffect(() => {
    if (open) writeOpen({ id: debateId, only, cursor, view });
  }, [open, debateId, only, cursor, view]);

  const close = useCallback(() => {
    writeOpen(null);
    setOpen(false);
    if (running) router.refresh();
  }, [running, router]);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", key);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", key);
      document.body.style.overflow = prev;
    };
  }, [open, close]);

  // mouvement réduit : la table se lit d'un coup, en liste
  const mode = calm && only === null ? "list" : view;
  const face = (id: string) => agents.find((a) => a.id === id) ?? { id, name: id, accent: "#a1a1aa" };
  const shownBeat = calm ? beats : beat;
  const finished = !live && (mode === "list" || cursor >= queue.length || (only !== null && cursor === queue.length - 1 && shownBeat >= beats));
  // pronostic affiché : la fenêtre reste sur ce match jusqu'à ce que l'utilisateur passe au suivant
  const atVerdict = mode === "play" && !!cur && shownBeat >= beats && !finished;
  const hasNext = cursor < queue.length - 1 || (live && only === null);
  const waiting = live && mode === "play" && !cur;

  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="fixed inset-0 z-[70] flex items-end justify-center bg-bg/80 backdrop-blur-md sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.div
            className="relative h-[100dvh] w-full overflow-hidden bg-surface sm:h-[min(820px,92dvh)] sm:max-w-lg sm:rounded-3xl sm:border sm:border-line"
            initial={calm ? false : { y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: "spring", stiffness: 260, damping: 30 }}
          >
            <StadiumBackdrop fade={false} className="absolute inset-0 opacity-90" />
            <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-b from-surface/75 via-surface/30 to-surface/70" />
            <div className="relative flex h-full flex-col">
            {/* en-tête */}
            <div className="flex items-center gap-2 border-b border-line bg-surface/70 px-4 pb-3 backdrop-blur-md pt-[max(12px,env(safe-area-inset-top))]">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{title}</p>
                <p className="text-xs text-ink-3">
                  {live ? `La table a étudié ${studied} match${studied > 1 ? "s" : ""} sur ${total}` : `${matches.length} match${matches.length > 1 ? "s" : ""} étudié${matches.length > 1 ? "s" : ""}`}
                </p>
              </div>
              {mode === "play" && !finished && !atVerdict && (
                <button type="button" onClick={() => setFast((f) => !f)} aria-pressed={fast} className={cn("inline-flex size-11 items-center justify-center rounded-xl", fast ? "text-accent" : "text-ink-3")} aria-label="Accélérer">
                  <FastForward className="size-5" />
                </button>
              )}
              {mode === "play" && (
                <button type="button" onClick={() => setView("list")} className="inline-flex size-11 items-center justify-center rounded-xl text-ink-3" aria-label="Voir la liste des matchs">
                  <List className="size-5" />
                </button>
              )}
              <button ref={closeRef} type="button" onClick={close} className="inline-flex size-11 items-center justify-center rounded-xl text-ink-2" aria-label="Fermer">
                <X className="size-5" />
              </button>
            </div>
            {live && (
              <div className="h-0.5 bg-line" aria-hidden>
                <div className="h-full bg-accent transition-[width] duration-700" style={{ width: `${total ? (studied / total) * 100 : 0}%` }} />
              </div>
            )}

            {/* corps */}
            <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-5">
              {error && <p className="mb-4 rounded-xl border border-warn/30 bg-warn/[0.06] px-3 py-2 text-sm text-warn">{error}</p>}
              {mode === "play" && cur && <MatchTalk key={cur.ref} m={cur} beat={calm ? beats : beat} nowMs={nowMs} face={face} index={cursor} count={only ? 1 : Math.max(total, matches.length)} />}
              {waiting && (
                <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
                  <TableThinking agents={agents} />
                  <p className="text-base font-semibold">{studied ? "La table étudie les matchs suivants…" : "La table relit les cotes et les dossiers…"}</p>
                  <p className="max-w-xs text-sm text-ink-3">Chaque match passe devant Scout, Atlas, Ghost, Vector puis Oracle.</p>
                </div>
              )}
              {mode === "play" && !cur && !live && (
                <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                  <p className="text-xl font-semibold">La table a fini</p>
                  <p className="max-w-xs text-sm text-ink-2">
                    {(() => { const k = matches.filter((m) => m.pick).length; return k === 1 ? "1 pronostic proposé. Il t'attend dans le billet : à toi de choisir." : `${k} pronostics proposés. Ils t'attendent dans le billet : à toi de choisir.`; })()}
                  </p>
                </div>
              )}
              {mode === "list" && <TableList matches={only ? queue : matches} face={face} live={live} nowMs={nowMs} />}
            </div>

            {/* pied */}
            {atVerdict && (
              <div className="flex gap-2 border-t border-line bg-surface/80 p-4 pb-[max(16px,env(safe-area-inset-bottom))] backdrop-blur-md">
                <button type="button" onClick={() => setView("list")} className="min-h-12 flex-1 rounded-xl border border-line-strong text-sm font-semibold">
                  Tous les pronostics
                </button>
                <button type="button" onClick={next} className="btn-primary min-h-12 flex-1 rounded-xl bg-accent text-sm font-semibold text-bg">
                  {hasNext ? "Match suivant" : "Terminer"}
                </button>
              </div>
            )}
            {finished && mode === "play" && (
              <div className="flex gap-2 border-t border-line p-4 pb-[max(16px,env(safe-area-inset-bottom))]">
                <button type="button" onClick={() => setView("list")} className="min-h-12 flex-1 rounded-xl border border-line-strong text-sm font-semibold">
                  Tous les pronostics
                </button>
                <button type="button" onClick={close} className="btn-primary min-h-12 flex-1 rounded-xl bg-accent text-sm font-semibold text-bg">
                  Fermer
                </button>
              </div>
            )}
            {mode === "list" && (
              <div className="border-t border-line p-4 pb-[max(16px,env(safe-area-inset-bottom))]">
                <button type="button" onClick={close} className="btn-primary min-h-12 w-full rounded-xl bg-accent text-sm font-semibold text-bg">
                  {live ? "Fermer (la table continue)" : "Fermer et voir mon billet"}
                </button>
              </div>
            )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** Un match à la table : les consultants parlent à tour de rôle, puis la carte du pronostic. */
function MatchTalk({ m, beat, face, index, count, nowMs }: { m: TableMatch; beat: number; face: (id: string) => Consultant; index: number; count: number; nowMs: number }) {
  const shown = m.voices.slice(0, beat);
  const speaking = beat > 0 && beat <= m.voices.length ? m.voices[beat - 1]!.id : null;
  const verdict = beat > m.voices.length;
  return (
    <div className="space-y-4">
      <div className="text-center">
        <p className="text-xs text-ink-3">
          Match {index + 1}/{count} · {m.competition} · {HM.format(new Date(m.kickoff))}
        </p>
        <p className="mt-1 text-xl font-semibold leading-tight">
          {m.home.name} <span className="text-ink-3">–</span> {m.away.name}
        </p>
      </div>
      <ol className="space-y-3" aria-live="polite">
        <AnimatePresence initial={false}>
          {shown.map((v) => {
            const c = face(v.id);
            return (
              <motion.li key={v.id} className="flex items-start gap-3" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
                <span className={cn("rounded-full transition-shadow", speaking === v.id && "shadow-[0_0_0_3px_var(--ring)]")} style={{ ["--ring" as string]: `${c.accent}55` }}>
                  <ConsultantFace c={c} size={40} speaking={speaking === v.id} />
                </span>
                <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md border border-line bg-surface-2/85 px-3 py-2 backdrop-blur-sm">
                  <p className="text-xs font-semibold" style={{ color: c.accent }}>
                    {c.name} <span className="font-normal text-ink-3">· {ROLE[v.id]}</span>
                  </p>
                  <p className="mt-0.5 text-[15px] leading-snug text-ink">{v.text}</p>
                </div>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ol>
      <AnimatePresence>{verdict && <PickCard m={m} nowMs={nowMs} />}</AnimatePresence>
    </div>
  );
}

/** Le pronostic d'Oracle : ce que Clément peut jouer, avec la cote ; la décision lui revient. */
export function PickCard({ m, nowMs, still = false }: { m: TableMatch; nowMs: number; still?: boolean }) {
  const conf = CONF_STYLE[m.confiance];
  const started = new Date(m.kickoff).getTime() <= nowMs;
  const ref = useRef<HTMLDivElement>(null);
  // à la table, le pronostic arrive sous la discussion : on le fait venir à l'écran
  useEffect(() => {
    if (!still) ref.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [still]);
  return (
    <motion.div
      ref={ref}
      className="scroll-mb-4 rounded-2xl border border-[#d8b45a]/40 bg-gradient-to-br from-[#d8b45a]/[0.09] to-transparent p-4"
      initial={still ? false : { opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: "spring", stiffness: 300, damping: 24 }}
    >
      {m.pick ? (
        <>
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-[#e6c877]">{m.extras?.length ? "Pronostic principal" : "Pronostic"}</p>
          <div className="mt-1 flex items-start justify-between gap-3">
            <p className="text-lg font-semibold leading-tight">{m.pick.label}</p>
            <p className="data shrink-0 text-2xl font-semibold">{oddsText(m.pick)}</p>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
            <span className={cn("rounded-full border px-2 py-0.5 font-medium", conf.cls)}>{conf.label}</span>
            {m.price && <span className="rounded-full border border-line-strong px-2 py-0.5 text-ink-2">{PRICE_LABEL[m.price]}</span>}
            <span className="text-ink-3">{m.pick.unpriced ? "cote à vérifier chez ton bookmaker" : m.pick.bookmaker}</span>
          </div>
          <div className="mt-3">
            <AddPick size="lg" disabled={started} leg={legOf(m, m.pick)} />
          </div>
          {!!m.extras?.length && (
            <div className="mt-4 border-t border-[#d8b45a]/25 pt-3">
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-[#e6c877]">Autres options</p>
              <ul className="mt-2 space-y-2">
                {m.extras.map((x) => (
                  <li key={x.pick.ref} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-medium leading-snug">{x.pick.label}</span>
                      <span className="block text-xs text-ink-3">
                        {x.pick.unpriced ? "cote à vérifier" : x.price ? PRICE_LABEL[x.price] : x.pick.bookmaker} · {Math.round(x.pick.p * 100)} % selon nos chiffres
                      </span>
                    </span>
                    <span className="data shrink-0 text-base font-semibold">{oddsText(x.pick)}</span>
                    <AddPick disabled={started} leg={legOf(m, x.pick)} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <p className="text-sm text-ink-2">Pas de pronostic : aucune donnée suffisante pour ce match.</p>
      )}
      <CatalogueDossier m={m} />
      <ModuleDossier m={m} />
    </motion.div>
  );
}

const STATUS_STYLE: Record<string, string> = {
  Confirmé: "border-emerald-400/40 text-emerald-300",
  Fiable: "border-sky-400/40 text-sky-300",
  Probable: "border-amber-300/40 text-amber-200",
  Incertain: "border-orange-400/40 text-orange-300",
  "Non vérifié": "border-orange-400/40 text-orange-300",
  Indisponible: "border-line-strong text-ink-3",
};

/** Toutes les probabilités d'avant-match du match, par famille : de quoi vérifier chaque pronostic possible. */
function CatalogueDossier({ m }: { m: TableMatch }) {
  if (!m.catalogue?.length) return null;
  const count = m.catalogue.reduce((a, f) => a + f.items.length, 0);
  return (
    <details className="group/cat mt-3 rounded-xl border border-line bg-surface-2/40">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-sm">
        <span className="flex-1 font-medium">Toutes les probabilités</span>
        <span className="text-xs text-ink-3">{count} paris étudiés</span>
        <ChevronDown className="size-4 shrink-0 text-ink-3 transition-transform group-open/cat:rotate-180" aria-hidden />
      </summary>
      {m.lambdas && (
        <p className="px-3 pb-1 text-xs text-ink-3">
          Buts attendus : {m.home.shortName} {n2(m.lambdas.home)}, {m.away.shortName} {n2(m.lambdas.away)} · calés sur {m.lambdas.source === "marché" ? "les cotes des bookmakers" : "le modèle de buts"}. Cote juste = 1 ÷ probabilité.
        </p>
      )}
      <ul className="space-y-1 px-2 pb-2">
        {m.catalogue.map((f) => (
          <li key={f.family}>
            <details className="group/fam rounded-lg">
              <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-lg px-1.5 text-[13px] hover:bg-surface-2/60">
                <span className="min-w-0 flex-1 truncate">{f.family}</span>
                <span className="text-[11px] text-ink-3">{f.items.length}</span>
              </summary>
              <ul className="px-1.5 pb-2 text-[13px]">
                {f.items
                  .slice()
                  .sort((a, b) => b.p - a.p)
                  .map((it) => (
                    <li key={`${it.market}|${it.selection}`} className="flex items-baseline gap-2 border-b border-line/50 py-1 last:border-0">
                      <span className="min-w-0 flex-1 leading-snug text-ink-2">{it.label}</span>
                      <span className="data w-10 shrink-0 text-right">{Math.round(it.p * 100)} %</span>
                      <span className="data w-[5.5rem] shrink-0 whitespace-nowrap text-right text-ink-3" title={it.odds ? "meilleure cote relevée" : "cote juste"}>
                        {it.odds ? n2(it.odds) : `juste ${n2(1 / it.p)}`}
                      </span>
                    </li>
                  ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Le dossier du match, module par module, chacun avec sa fiabilité : ce que la table savait, et ce qu'elle ignorait. */
function ModuleDossier({ m }: { m: TableMatch }) {
  const mods = (m.data ?? []).filter((d) => /^\d\d · /.test(d.title));
  if (!mods.length) return null;
  const known = mods.filter((d) => d.status && d.status !== "Indisponible").length;
  return (
    <details className="group/dossier mt-3 rounded-xl border border-line bg-surface-2/40">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-sm">
        <span className="flex-1 font-medium">Le dossier</span>
        <span className="text-xs text-ink-3">
          {known} modules renseignés sur {mods.length}
        </span>
        <ChevronDown className="size-4 shrink-0 text-ink-3 transition-transform group-open/dossier:rotate-180" aria-hidden />
      </summary>
      <ul className="space-y-1 px-2 pb-2">
        {mods.map((d) => (
          <li key={d.title}>
            <details className="group/mod rounded-lg">
              <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-lg px-1.5 text-[13px] hover:bg-surface-2/60">
                <span className="min-w-0 flex-1 truncate">{d.title}</span>
                {d.status && <span className={cn("shrink-0 rounded-full border px-1.5 py-px text-[11px]", STATUS_STYLE[d.status] ?? STATUS_STYLE.Indisponible)}>{d.status}</span>}
              </summary>
              <ul className="space-y-1 px-2 pb-2 pt-0.5 text-[13px] leading-snug text-ink-2">
                {d.lines.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Tous les pronostics de la table, la discussion repliée sous chacun. */
function TableList({ matches, face, live, nowMs }: { matches: TableMatch[]; face: (id: string) => Consultant; live: boolean; nowMs: number }) {
  const rank = { forte: 0, moyenne: 1, faible: 2 } as const;
  const sorted = matches.slice().sort((a, b) => Number(!a.pick) - Number(!b.pick) || rank[a.confiance] - rank[b.confiance] || a.kickoff.localeCompare(b.kickoff));
  return (
    <div className="space-y-2">
      {live && <p className="pb-1 text-sm text-ink-3">La table continue : les matchs suivants s&apos;ajoutent ici.</p>}
      {sorted.map((m) => (
        <details key={m.ref} className="smooth group rounded-2xl border border-line">
          <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium">{m.label}</span>
              <span className="block truncate text-[13px] text-ink-2">{m.pick ? `${m.pick.label} · ${oddsText(m.pick)}${m.extras?.length ? ` · +${m.extras.length} option${m.extras.length > 1 ? "s" : ""}` : ""}` : "pas de pronostic"}</span>
            </span>
            <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium", CONF_STYLE[m.confiance].cls)}>{m.confiance}</span>
            <ChevronDown className="size-4 shrink-0 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="space-y-3 px-3 pb-3">
            <ul className="space-y-2.5">
              {m.voices.map((v) => {
                const c = face(v.id);
                return (
                  <li key={v.id} className="flex items-start gap-2.5">
                    <ConsultantFace c={c} size={30} />
                    <p className="min-w-0 text-sm leading-snug">
                      <span className="text-xs font-semibold" style={{ color: c.accent }}>
                        {c.name}
                      </span>
                      <br />
                      <span className="text-ink-2">{v.text}</span>
                    </p>
                  </li>
                );
              })}
            </ul>
            <PickCard m={m} nowMs={nowMs} still />
          </div>
        </details>
      ))}
    </div>
  );
}
