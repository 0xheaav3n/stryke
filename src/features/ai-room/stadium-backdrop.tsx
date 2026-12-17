import { cn } from "@/lib/cn";

/*
 * Décor du Lab : un stade de nuit vu depuis la tribune. Pelouse rayée en perspective, tribunes garnies, quatre
 * pylônes d'éclairage dont les faisceaux respirent, quelques flashs dans la foule. Pur SVG, rien à télécharger ;
 * immobile en mouvement réduit.
 */

// bandes de tonte, plus larges vers le bas (perspective)
const STRIPES = [330, 349, 371, 397, 428, 465, 510, 565, 640];
// flashs d'appareils photo dans les tribunes : x, y, délai (s)
const FLASHES: [number, number, number][] = [
  [118, 262, 0.4], [214, 228, 2.1], [302, 247, 3.6], [377, 214, 1.2], [455, 238, 4.4],
  [531, 221, 0.9], [612, 251, 2.8], [690, 232, 5.1], [168, 294, 3.1], [646, 289, 1.7],
];

export function StadiumBackdrop({ className, fade = true }: { className?: string; fade?: boolean }) {
  return (
    <div aria-hidden className={cn("pointer-events-none overflow-hidden", fade && "stadium-fade", className)}>
      <svg viewBox="0 0 800 600" preserveAspectRatio="xMidYMax slice" className="size-full">
        <defs>
          <linearGradient id="st-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#07090c" />
            <stop offset="1" stopColor="#0f161b" />
          </linearGradient>
          <linearGradient id="st-stand" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1a222b" />
            <stop offset="1" stopColor="#0d1217" />
          </linearGradient>
          <pattern id="st-crowd" width="9" height="7" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1.3" fill="#c9d3dc" opacity="0.22" />
            <circle cx="6.5" cy="5" r="1.2" fill="#C5F368" opacity="0.12" />
          </pattern>
          <linearGradient id="st-beam" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#f4f8e8" stopOpacity="0.5" />
            <stop offset="1" stopColor="#f4f8e8" stopOpacity="0" />
          </linearGradient>
          <radialGradient id="st-haze" cx="0.5" cy="0.55" r="0.55">
            <stop offset="0" stopColor="#C5F368" stopOpacity="0.2" />
            <stop offset="1" stopColor="#C5F368" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="st-lamp">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.95" />
            <stop offset="0.35" stopColor="#f2f7dc" stopOpacity="0.45" />
            <stop offset="1" stopColor="#f2f7dc" stopOpacity="0" />
          </radialGradient>
          <clipPath id="st-pitch">
            <polygon points="130,330 670,330 800,640 0,640" />
          </clipPath>
        </defs>

        <rect width="800" height="600" fill="url(#st-sky)" />

        {/* tribunes */}
        <path d="M0,330 L0,170 Q400,120 800,170 L800,330 Z" fill="url(#st-stand)" />
        <path d="M0,330 L0,170 Q400,120 800,170 L800,330 Z" fill="url(#st-crowd)" />
        <path d="M0,170 Q400,120 800,170" fill="none" stroke="#2a343e" strokeWidth="3" />
        <path d="M0,214 Q400,170 800,214" fill="none" stroke="#0a0e12" strokeWidth="4" opacity="0.7" />
        <rect y="318" width="800" height="12" fill="#0b1014" />
        {FLASHES.map(([x, y, d]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="2.4" fill="#ffffff" className="stadium-flash" style={{ animationDelay: `${d}s` }} />
        ))}

        {/* pelouse */}
        <g clipPath="url(#st-pitch)">
          {STRIPES.slice(0, -1).map((y, i) => (
            <rect key={y} x="0" y={y} width="800" height={STRIPES[i + 1]! - y} fill={i % 2 ? "#123a20" : "#17482a"} />
          ))}
          <g fill="none" stroke="#e9f2e4" strokeOpacity="0.38" strokeWidth="2">
            <polygon points="150,338 650,338 770,640 30,640" />
            <line x1="92" y1="455" x2="708" y2="455" />
            <ellipse cx="400" cy="455" rx="118" ry="30" />
            <polygon points="300,338 500,338 512,366 288,366" />
          </g>
          <ellipse cx="400" cy="455" rx="3" ry="1.5" fill="#e9f2e4" opacity="0.5" />
        </g>
        <rect width="800" height="600" fill="url(#st-haze)" />

        {/* faisceaux et pylônes */}
        <g className="stadium-beams">
          <polygon points="70,58 118,58 420,480 150,560" fill="url(#st-beam)" opacity="0.10" />
          <polygon points="682,58 730,58 650,560 380,480" fill="url(#st-beam)" opacity="0.10" />
        </g>
        <g className="stadium-beams stadium-beams-late">
          <polygon points="232,96 262,96 470,430 300,470" fill="url(#st-beam)" opacity="0.07" />
          <polygon points="538,96 568,96 500,470 330,430" fill="url(#st-beam)" opacity="0.07" />
        </g>
        {[
          [94, 58, 1],
          [706, 58, 1],
          [247, 96, 0.7],
          [553, 96, 0.7],
        ].map(([x, y, s]) => (
          <g key={x}>
            <line x1={x} y1={y! + 10} x2={x} y2="330" stroke="#1d252d" strokeWidth={5 * s!} />
            <circle cx={x} cy={y} r={40 * s!} fill="url(#st-lamp)" className="stadium-lamp" />
            <rect x={x! - 22 * s!} y={y! - 8 * s!} width={44 * s!} height={16 * s!} rx="3" fill="#f7faef" opacity="0.75" />
          </g>
        ))}
      </svg>
    </div>
  );
}
