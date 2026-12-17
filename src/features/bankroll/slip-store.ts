"use client";

import { useSyncExternalStore } from "react";

/**
 * Paris en préparation, conservés sur l'appareil (localStorage), même après fermeture de l'application.
 * Plusieurs bulletins à la fois (simples ou combinés) ; les ajouts vont dans le bulletin actif.
 */
export interface SlipLeg {
  key: string;
  matchId: string | null;
  matchLabel: string;
  competition: string;
  market: string;
  selection: string;
  odds: number;
  /** cote à vérifier chez son bookmaker (option du Lab sans cote relevée : `odds` est la cote minimale conseillée) */
  check?: boolean;
}
export interface Slip {
  id: string;
  legs: SlipLeg[];
}
interface Board {
  active: string;
  slips: Slip[];
}

const KEY = "far-slips-v2";
const OLD_KEY = "far-slip-v1";
const EMPTY_LEGS: SlipLeg[] = [];
const newId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const EMPTY_BOARD: Board = { active: "s0", slips: [{ id: "s0", legs: [] }] };
let cache: Board | null = null;
const listeners = new Set<() => void>();

function read(): Board {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) cache = JSON.parse(raw) as Board;
    else {
      // ancien bulletin unique : il devient le premier bulletin
      const old = localStorage.getItem(OLD_KEY);
      const legs = old ? (JSON.parse(old) as SlipLeg[]) : [];
      const id = newId();
      cache = { active: id, slips: [{ id, legs }] };
    }
  } catch {
    cache = EMPTY_BOARD;
  }
  if (!cache.slips.length || !cache.slips.some((s) => s.id === cache!.active)) {
    const id = cache.slips[0]?.id ?? newId();
    cache = { active: id, slips: cache.slips.length ? cache.slips : [{ id, legs: [] }] };
  }
  return cache;
}

function write(next: Board) {
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* stockage indisponible : les bulletins restent en mémoire */
  }
  listeners.forEach((l) => l());
}

const keyOf = (l: Omit<SlipLeg, "key">) => `${l.matchId ?? l.matchLabel}|${l.market}|${l.selection}`;
const edit = (id: string, f: (legs: SlipLeg[]) => SlipLeg[]) => {
  const b = read();
  write({ ...b, slips: b.slips.map((s) => (s.id === id ? { ...s, legs: f(s.legs) } : s)) });
};
/** Une sélection sur un match déjà présent le remplace (pas de combiné corrélé). */
const put = (legs: SlipLeg[], leg: Omit<SlipLeg, "key">) => {
  const key = keyOf(leg);
  const rest = legs.filter((l) => (leg.matchId ? l.matchId !== leg.matchId : l.key !== key));
  return [...rest, { ...leg, key }].slice(-12);
};

export const slip = {
  /** Ajoute une sélection au bulletin actif. */
  add(leg: Omit<SlipLeg, "key">) {
    edit(read().active, (legs) => put(legs, leg));
  },
  addTo(id: string, leg: Omit<SlipLeg, "key">) {
    edit(id, (legs) => put(legs, leg));
  },
  replace(legs: Omit<SlipLeg, "key">[]) {
    edit(read().active, () => legs.map((l) => ({ ...l, key: keyOf(l) })));
  },
  /** Cote relevée par l'utilisateur chez son bookmaker, pour une sélection « cote à vérifier ». */
  setOdds(key: string, odds: number, id = read().active) {
    edit(id, (legs) => legs.map((l) => (l.key === key ? { ...l, odds, check: false } : l)));
  },
  remove(key: string, id = read().active) {
    edit(id, (legs) => legs.filter((l) => l.key !== key));
  },
  clear(id = read().active) {
    edit(id, () => []);
  },
  /** Nouveau bulletin vide, qui devient l'actif (s'il n'y en a pas déjà un vide). */
  create() {
    const b = read();
    const empty = b.slips.find((s) => !s.legs.length);
    if (empty) return write({ ...b, active: empty.id });
    const id = newId();
    write({ active: id, slips: [...b.slips, { id, legs: [] }] });
  },
  activate(id: string) {
    const b = read();
    if (b.slips.some((s) => s.id === id)) write({ ...b, active: id });
  },
  /** Retire un bulletin (validé ou abandonné) ; il en reste toujours un. */
  drop(id: string) {
    const b = read();
    const slips = b.slips.filter((s) => s.id !== id);
    if (!slips.length) slips.push({ id: newId(), legs: [] });
    write({ active: b.active === id ? slips[slips.length - 1]!.id : b.active, slips });
  },
};

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Sélections du bulletin actif. */
export function useSlip() {
  return useSyncExternalStore(
    subscribe,
    () => {
      const b = read();
      return b.slips.find((s) => s.id === b.active)?.legs ?? EMPTY_LEGS;
    },
    () => EMPTY_LEGS,
  );
}

/** Tous les bulletins et l'actif. */
export function useSlips() {
  return useSyncExternalStore(subscribe, read, () => EMPTY_BOARD);
}
