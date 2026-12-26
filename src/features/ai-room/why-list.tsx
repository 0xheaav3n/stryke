import { AlertTriangle, Coins, Lightbulb, TrendingUp, Trophy, UserX } from "lucide-react";
import type { WhyPoint } from "./why-points";

const ICON = { forme: TrendingUp, enjeu: Trophy, absences: UserX, prix: Coins, avis: Lightbulb } as const;

/** « Pourquoi » en 3 points courts. */
export function WhyList({ points, className }: { points: WhyPoint[]; className?: string }) {
  if (!points.length) return null;
  return (
    <ul className={className ?? "space-y-2"}>
      {points.map((p, i) => {
        const Icon = p.label === "Attention" ? AlertTriangle : ICON[p.icon];
        return (
          <li key={i} className="flex gap-2.5 text-[13px] leading-snug">
            <Icon className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
            <p>
              <b className="font-semibold">{p.label}</b> <span className="text-ink-2">· {p.text}</span>
            </p>
          </li>
        );
      })}
    </ul>
  );
}
