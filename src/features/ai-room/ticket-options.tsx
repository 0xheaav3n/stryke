import Link from "next/link";
import { Check, Flame, Plus, Scale, ShieldCheck, X } from "lucide-react";
import { AgentAvatar } from "@/features/ai-room/agent-avatar";
import { legPick } from "@/features/bankroll/combo";
import { formatOdds } from "@/lib/format";
import { cn } from "@/lib/cn";

interface TicketSuggestion {
  id: string;
  risk: string | null;
  odds: number;
  rationale: string;
  stake: number | null;
  expectedValue: number | null;
  support: string | null;
  result: string | null;
  bet: { id: string } | null;
  legs: {
    id: string;
    matchLabel: string;
    market: string;
    selection: string;
    odds: number;
    bookmaker: string | null;
    winamax: number | null;
    estimatedProbability: number | null;
    marketProb: number | null;
    modelProb: number | null;
    result: string | null;
  }[];
}

interface LegSupport {
  pour?: string[];
  contre?: string[];
  votes?: { agentId: string; vote: string; reason: string }[];
}

const RISK = {
  PRUDENT: { label: "Prudent", icon: ShieldCheck, cls: "border-pos/40 bg-pos/10 text-pos" },
  EQUILIBRE: { label: "Équilibré", icon: Scale, cls: "border-accent/40 bg-accent/10 text-accent" },
  AUDACIEUX: { label: "Audacieux", icon: Flame, cls: "border-warn/40 bg-warn/10 text-warn" },
} as const;

const pct = (p: number) => `${Math.round(p * 100)} %`;
const money = (v: number) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(v);

function parseSupport(raw: string | null): { legs: LegSupport[]; capital: number | null } {
  if (!raw) return { legs: [], capital: null };
  try {
    const j = JSON.parse(raw) as { legs?: LegSupport[]; capital?: number };
    return { legs: j.legs ?? [], capital: typeof j.capital === "number" ? j.capital : null };
  } catch {
    return { legs: [], capital: null };
  }
}

/**
 * Ticket final : options construites par l'application à partir des chiffres et des votes des spécialistes.
 * Probabilités et espérance calculées par l'application ; pour chaque sélection, qui la soutient et qui s'y oppose.
 */
export function TicketOptions({ suggestions, agents }: { suggestions: TicketSuggestion[]; agents: { id: string; name: string; accent: string }[] }) {
  const agent = new Map(agents.map((a) => [a.id, a]));
  return (
    <div className="rounded-2xl border border-line bg-surface px-4 py-4 sm:px-5">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <p className="text-sm font-semibold">Le ticket</p>
        <p className="text-[11px] text-ink-3">rien n&apos;est joué sans vous</p>
      </div>
      <ul className="space-y-3">
        {suggestions.map((s) => {
          const r = RISK[(s.risk ?? "EQUILIBRE") as keyof typeof RISK] ?? RISK.EQUILIBRE;
          const probs = s.legs.map((l) => l.estimatedProbability);
          const p = probs.every((x) => x != null) ? probs.reduce<number>((a, x) => a * (x as number), 1) : null;
          const ev = s.expectedValue ?? (p != null ? p * s.odds - 1 : null);
          const [title, reason] = s.rationale.split(" — ");
          const sup = parseSupport(s.support);
          const v2 = s.support != null;
          return (
            <li key={s.id} className="rounded-xl border border-line-strong bg-surface-2/40 p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={cn("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold", r.cls)}>
                      <r.icon className="size-3" /> {r.label}
                    </span>
                    {s.result === "WON" && <span className="rounded-md border border-pos/40 bg-pos/10 px-1.5 py-0.5 text-[11px] font-semibold text-pos">Gagné</span>}
                    {s.result === "LOST" && <span className="rounded-md border border-neg/40 bg-neg/10 px-1.5 py-0.5 text-[11px] font-semibold text-neg">Perdu</span>}
                  </div>
                  <p className="mt-1.5 text-sm font-medium leading-snug">{title}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-[10px] text-ink-3">Cote</p>
                  <p className="data text-xl font-semibold">{formatOdds(s.odds)}</p>
                </div>
              </div>
              <ul className="mt-2 space-y-2">
                {s.legs.map((l, i) => {
                  const ls = sup.legs[i];
                  return (
                    <li key={l.id} className="text-xs">
                      <div className="flex items-baseline gap-2">
                        <span className="min-w-0 truncate">
                          {l.result === "WON" ? <Check className="mr-1 inline size-3 text-pos" /> : l.result === "LOST" ? <X className="mr-1 inline size-3 text-neg" /> : null}
                          <span className="font-medium text-ink">{legPick(l.matchLabel, l.market, l.selection)}</span>
                          <span className="text-ink-3"> · {l.matchLabel}</span>
                        </span>
                        <span className="data ml-auto shrink-0 text-right text-ink-2">
                          {formatOdds(l.odds)}
                          {l.bookmaker && <span className="block text-[10px] text-ink-3">{l.bookmaker}</span>}
                          {l.winamax && <span className="block text-[10px] text-[#e5484d]">Winamax {formatOdds(l.winamax)}</span>}
                        </span>
                      </div>
                      {v2 && (
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-ink-3">
                          {l.marketProb != null && <span>marché {pct(l.marketProb)}</span>}
                          {l.modelProb != null && <span>modèle {pct(l.modelProb)}</span>}
                          {l.estimatedProbability != null && <span className="text-ink-2">retenue {pct(l.estimatedProbability)}</span>}
                          {ls?.votes?.map((v) => {
                            const a = agent.get(v.agentId);
                            if (!a) return null;
                            return (
                              <span key={v.agentId} title={`${a.name} : ${v.vote === "POUR" ? "pour" : v.vote === "VETO" ? "veto" : "contre"} — ${v.reason}`} className="inline-flex items-center gap-0.5">
                                <AgentAvatar id={a.id} accent={a.accent} size="sm" className="size-5" />
                                {v.vote === "POUR" ? <Check className="size-3 text-pos" /> : <X className="size-3 text-neg" />}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              {reason && <p className="mt-2 text-xs leading-relaxed text-ink-2">{reason}</p>}
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
                <div className="text-[11px] text-ink-3">
                  <p>
                    {p != null ? <>Chance <span className="data text-ink-2">{pct(p)}</span> · </> : null}
                    {ev != null ? (
                      <span className={ev > 0 ? "text-pos" : "text-ink-3"}>{ev > 0 ? `espérance +${Math.round(ev * 100)} %` : `espérance ${Math.round(ev * 100)} %`}</span>
                    ) : (
                      "espérance non calculable"
                    )}
                  </p>
                  {s.stake != null && (
                    <p className="mt-0.5">
                      {s.stake > 0 ? (
                        <>
                          Mise conseillée <span className="data text-ink-2">{money(s.stake)}</span>
                          {sup.capital ? ` sur ${money(sup.capital)}` : ""} (¼ Kelly, 2 % max)
                        </>
                      ) : (
                        "Pas d'avantage mesuré : aucune mise conseillée"
                      )}
                    </p>
                  )}
                </div>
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
      <p className="mt-3 text-[10px] leading-relaxed text-ink-3">
        Cotes réelles des bookmakers agréés en France. Chance calculée par l&apos;application (75 % marché sans marge + 25 % modèle) ; les spécialistes votent, ils ne fixent aucun chiffre. Suivi automatique sans argent réel ; paris fictifs uniquement.
      </p>
    </div>
  );
}
