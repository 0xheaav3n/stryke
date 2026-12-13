import { Binoculars, Calculator, Gavel, Sigma, Swords, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

const ICONS: Record<string, LucideIcon> = {
  DATA_SCIENTIST: Sigma,
  SCOUT: Binoculars,
  QUANT: Calculator,
  CONTRARIAN: Swords,
  CHAIRMAN: Gavel,
};

export function AgentAvatar({ id, accent, size = "md", className }: { id: string; accent: string; size?: "sm" | "md" | "lg"; className?: string }) {
  const Icon = ICONS[id] ?? Sigma;
  const dims = size === "lg" ? "size-12" : size === "sm" ? "size-7" : "size-9";
  const icon = size === "lg" ? "size-5" : size === "sm" ? "size-3.5" : "size-4";
  return (
    <span
      className={cn("relative grid shrink-0 place-items-center rounded-full border", dims, className)}
      style={{ borderColor: `${accent}66`, background: `radial-gradient(circle at 30% 25%, ${accent}40, ${accent}12 70%)`, color: accent }}
      aria-hidden
    >
      <Icon className={icon} strokeWidth={2} />
    </span>
  );
}
