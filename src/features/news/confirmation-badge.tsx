import { Badge } from "@/components/ui/badge";
import { CONFIRMATION_LABELS, type ConfirmationLevel } from "@/server/news/assess";

const TONE: Record<ConfirmationLevel, "pos" | "accent" | "neutral" | "warn" | "neg"> = { A: "pos", B: "accent", C: "neutral", D: "warn", E: "neg" };

export function ConfirmationBadge({ level }: { level: string }) {
  const l = (level in CONFIRMATION_LABELS ? level : "C") as ConfirmationLevel;
  return (
    <Badge tone={TONE[l]} className="font-mono">
      <span title={CONFIRMATION_LABELS[l].long}>
        {l} · {CONFIRMATION_LABELS[l].short}
      </span>
    </Badge>
  );
}
