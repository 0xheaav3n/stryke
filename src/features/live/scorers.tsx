import { cn } from "@/lib/cn";

export interface Goal {
  minute: number;
  side: string;
  player: string;
  detail: string | null;
}

const short = (name: string) => {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? parts.slice(1).join(" ") : name;
};
const fmt = (g: Goal) => {
  const extra = g.detail?.match(/^\d+'\+\d+/)?.[0];
  const kind = g.detail?.includes("penalty") ? " (pen.)" : g.detail?.includes("contre son camp") ? " (csc)" : "";
  return `${short(g.player)} ${extra ?? `${g.minute}'`}${kind}`;
};

/** Buteurs sous le score : ceux de l'équipe à domicile à gauche, ceux des visiteurs à droite. */
export function Scorers({ goals, className }: { goals: Goal[]; className?: string }) {
  if (!goals.length) return null;
  const home = goals.filter((g) => g.side === "HOME");
  const away = goals.filter((g) => g.side === "AWAY");
  return (
    <span className={cn("grid grid-cols-2 gap-2 text-[11px] leading-snug text-ink-3", className)}>
      <span>{home.length ? `⚽ ${home.map(fmt).join(", ")}` : ""}</span>
      <span className="text-right">{away.length ? `${away.map(fmt).join(", ")} ⚽` : ""}</span>
    </span>
  );
}
