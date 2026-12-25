/**
 * Fond « maillot » : la carte est partagée en diagonale aux couleurs des deux clubs, sous une trame d'hexagones,
 * puis fondue vers la couleur de la page. Purement décoratif.
 */
export function DuoBackdrop({ home, away, strength = 0.85, fade = "var(--color-bg)" }: { home: string; away: string; strength?: number; fade?: string }) {
  const mix = (c: string) => `color-mix(in oklab, ${c} ${Math.round(strength * 100)}%, #0a0a0b)`;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-0" style={{ background: `linear-gradient(115deg, ${mix(home)} 0%, ${mix(home)} 47%, ${mix(away)} 53%, ${mix(away)} 100%)` }} />
      <svg className="absolute inset-0 size-full opacity-[0.22]">
        <defs>
          <pattern id="duo-hex" width="17" height="29.4" patternUnits="userSpaceOnUse">
            <path d="M8.5 0 17 4.9v9.8l-8.5 4.9L0 14.7V4.9zM8.5 19.6v9.8" fill="none" stroke="white" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#duo-hex)" />
      </svg>
      <div className="absolute inset-0" style={{ background: `linear-gradient(180deg, rgb(10 10 11 / 0.12) 0%, rgb(10 10 11 / 0.22) 45%, ${fade} 100%)` }} />
    </div>
  );
}
