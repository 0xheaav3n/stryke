import { cn } from "@/lib/cn";
import { APP_NAME, APP_TAGLINE } from "@/lib/config";

/** Tracé de l'emblème : hexagone en double chevron formant un « S » (grille 100 × 100). */
export const STRYKE_MARK_PATH =
  "M47.5 3.5L7.0 27.0L7.0 41.0L47.5 64.5L47.5 49.5L20.8 34.0L47.5 18.5ZM7.0 57.0L47.5 80.5L47.5 96.5L7.0 73.0ZM52.5 96.5L93.0 73.0L93.0 59.0L52.5 35.5L52.5 50.5L79.2 66.0L52.5 81.5ZM93.0 43.0L52.5 19.5L52.5 3.5L93.0 27.0Z";

/** Symbole seul. Couleur par défaut : Stryke Lime ; « currentColor » pour la version monochrome. */
export function StrykeMark({ className, title, mono = false, brand = false }: { className?: string; title?: string; mono?: boolean; brand?: boolean }) {
  return (
    // data-brand-mark : l'emblème de l'en-tête, où vient se poser celui de la cinématique d'ouverture
    <svg viewBox="0 0 100 100" className={cn("shrink-0", className)} role={title ? "img" : undefined} aria-hidden={title ? undefined : true} data-brand-mark={brand ? "" : undefined}>
      {title && <title>{title}</title>}
      <path d={STRYKE_MARK_PATH} fill={mono ? "currentColor" : "var(--color-accent)"} />
    </svg>
  );
}

/** Logo horizontal : symbole + logotype espacé ; signature optionnelle sous l'ensemble. */
export function StrykeLogo({ className, tagline = false, size = "md" }: { className?: string; tagline?: boolean; size?: "sm" | "md" | "lg" }) {
  const s = { sm: ["size-6", "text-[13px]", "text-[7.5px]"], md: ["size-8", "text-[17px]", "text-[8px]"], lg: ["size-14", "text-3xl", "text-[11px]"] }[size];
  return (
    <span className={cn("inline-flex flex-col", className)}>
      <span className="inline-flex items-center gap-3">
        <StrykeMark className={s[0]} brand />
        <span className={cn("font-display font-semibold uppercase leading-none tracking-[0.34em] text-ink", s[1])} aria-label={APP_NAME}>
          {APP_NAME}
        </span>
      </span>
      {tagline && <span className={cn("mt-2.5 whitespace-nowrap font-display uppercase leading-none tracking-[0.24em] text-ink-3", s[2])}>{APP_TAGLINE}</span>}
    </span>
  );
}
