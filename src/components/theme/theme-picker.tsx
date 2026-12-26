"use client";

import { useSyncExternalStore } from "react";
import { cn } from "@/lib/cn";
import { THEME_KEY, type ThemeChoice } from "./theme";

const listeners = new Set<() => void>();
const read = (): ThemeChoice => {
  const t = typeof localStorage === "undefined" ? null : localStorage.getItem(THEME_KEY);
  return t === "light" || t === "dark" ? t : "auto";
};
function choose(t: ThemeChoice) {
  if (t === "auto") {
    localStorage.removeItem(THEME_KEY);
    document.documentElement.removeAttribute("data-theme");
  } else {
    localStorage.setItem(THEME_KEY, t);
    document.documentElement.setAttribute("data-theme", t);
  }
  listeners.forEach((l) => l());
}

/** Apparence : automatique (réglage du téléphone), claire ou sombre. */
export function ThemePicker() {
  const theme = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    read,
    () => "auto" as ThemeChoice,
  );
  return (
    <div className="flex items-center gap-3">
      <span className="min-w-0 flex-1 text-sm">Apparence</span>
      <div className="flex rounded-full border border-line bg-surface-2 p-0.5" role="radiogroup" aria-label="Apparence">
        {(
          [
            ["auto", "Auto"],
            ["light", "Clair"],
            ["dark", "Sombre"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={theme === k}
            onClick={() => choose(k)}
            className={cn("min-h-9 rounded-full px-3 text-xs font-semibold transition-colors", theme === k ? "bg-accent text-bg" : "text-ink-2")}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
