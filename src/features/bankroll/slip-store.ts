"use client";

import { useSyncExternalStore } from "react";

/** Bulletin de pari en cours, conservé sur l'appareil (localStorage), même après fermeture de l'application. */
export interface SlipLeg {
  key: string;
  matchId: string | null;
  matchLabel: string;
  competition: string;
  market: string;
  selection: string;
  odds: number;
}

const KEY = "far-slip-v1";
const EMPTY: SlipLeg[] = [];
let cache: SlipLeg[] | null = null;
const listeners = new Set<() => void>();

function read(): SlipLeg[] {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    cache = raw ? (JSON.parse(raw) as SlipLeg[]) : [];
  } catch {
    cache = [];
  }
  return cache;
}

function write(next: SlipLeg[]) {
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* stockage indisponible : le bulletin reste en mémoire */
  }
  listeners.forEach((l) => l());
}

export const slip = {
  /** Ajoute une sélection ; une sélection sur un match déjà présent le remplace (pas de combiné corrélé). */
  add(leg: Omit<SlipLeg, "key">) {
    const key = `${leg.matchId ?? leg.matchLabel}|${leg.market}|${leg.selection}`;
    const rest = read().filter((l) => (leg.matchId ? l.matchId !== leg.matchId : l.key !== key));
    write([...rest, { ...leg, key }].slice(-12));
  },
  replace(legs: Omit<SlipLeg, "key">[]) {
    write(legs.map((l) => ({ ...l, key: `${l.matchId ?? l.matchLabel}|${l.market}|${l.selection}` })));
  },
  remove(key: string) {
    write(read().filter((l) => l.key !== key));
  },
  clear() {
    write([]);
  },
};

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useSlip() {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}
