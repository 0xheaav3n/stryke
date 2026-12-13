import Link from "next/link";
import { Plus, ShieldCheck, Scale, Flame } from "lucide-react";
import { legPick } from "@/features/bankroll/combo";
import { formatOdds } from "@/lib/format";
import { cn } from "@/lib/cn";

interface TicketSuggestion {
  id: string;
  risk: string | null;
  odds: number;
  rationale: string;
  bet: { id: string } | null;
  legs: { id: string; matchLabel: string; market: string; selection: string; odds: number; bookmaker: string | null; estimatedProbability: number | null }[];
}

const RISK = {
  PRUDENT: { label: "Prudent", icon: ShieldCheck, cls: "border-pos/40 bg-pos/10 text-pos" },
  EQUILIBRE: { label: "Équilibré", icon: Scale, cls: "border-accent/40 bg-accent/10 text-accent" },
  AUDACIEUX: { label: "Audacieux", icon: Flame, cls: "border-warn/40 bg-warn/10 text-warn" },
} as const;

/**
 * Ticket final de l'analyse : options classées du plus prudent au plus audacieux.
 * Cotes réelles (contrôlées), probabilité estimée par les agents et valeur calculée par l'application.
 */
export function TicketOptions({ suggestions, studied }: { suggestions: TicketSuggestion[]; studied: number }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-4 py-4 sm:px-5">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <p className="text-sm font-semibold">Le ticket</p>
        <p className="text-[11px] text-ink-3">{studied ? `${studied} sélections étudiées · ` : ""}rien n&apos;est joué sans vous</p>
      </div>
      <ul className="space-y-3">
        {suggestions.map((s) => {
          const r = RISK[(s.risk ?? "EQUILIBRE") as keyof typeof RISK] ?? RISK.EQUILIBRE;
          const probs = s.legs.map((l) => l.estimatedProbability);
          const p = probs.every((x) => x != null) ? probs.reduce<number>((a, x) => a * (x as number), 1) : null;
          const ev = p != null ? p * s.odds - 1 : null;
          const [title, reason] = s.rationale.split(" — ");
          return (
            <li key={s.id} className="rounded-xl border border-line-strong bg-surface-2/40 p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className={cn("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold", r.cls)}>
                    <r.icon className="size-3" /> {r.label}
                  </span>
                  <p className="mt-1.5 text-sm font-medium leading-snug">{title}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-[10px] text-ink-3">Cote</p>
                  <p className="data text-xl font-semibold">{formatOdds(s.odds)}</p>
                </div>
              </div>
              <ul className="mt-2 space-y-1">
                {s.legs.map((l) => (
                  <li key={l.id} className="flex items-baseline gap-2 text-xs">
                    <span className="min-w-0 truncate">
                      <span className="font-medium text-ink">{legPick(l.matchLabel, l.market, l.selection)}</span>
                      <span className="text-ink-3"> · {l.matchLabel}</span>
                    </span>
                    <span className="data ml-auto shrink-0 text-ink-2">{formatOdds(l.odds)}</span>
                  </li>
                ))}
              </ul>
              {reason && <p className="mt-2 text-xs leading-relaxed text-ink-2">{reason}</p>}
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
                <p className="text-[11px] text-ink-3">
                  {p != null ? <>Chance estimée <span className="data text-ink-2">{Math.round(p * 100)} %</span> · </> : null}
                  {ev != null ? (
                    <span className={ev > 0 ? "text-pos" : "text-ink-3"}>{ev > 0 ? `valeur + ${Math.round(ev * 100)} %` : "pas de valeur selon le modèle"}</span>
                  ) : (
                    "valeur non calculable"
                  )}
                </p>
                {s.bet ? (
                  <span className="text-xs text-pos">Ajouté</span>
                ) : (
                  <Link href={`/bankroll?suggestion=${s.id}#nouveau-pari`} className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-bg">
                    <Plus className="size-3.5" /> Au bulletin
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-[10px] leading-relaxed text-ink-3">Cotes réelles (meilleure cote du marché). Chance estimée par les agents à partir des données ; la « valeur » compare cette chance à la cote. Paris fictifs uniquement.</p>
    </div>
  );
}
