import Link from "next/link";
import { Check, Crosshair, Flame, Plus, Scale, ShieldCheck, Ticket, X } from "lucide-react";
import { AgentAvatar } from "@/features/ai-room/agent-avatar";
import { plainChance, plainPick, plainValue } from "@/server/agents/plain";
import { tidy } from "@/features/ai-room/chat-text";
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
  CARTE: { label: "Valeur", icon: Ticket, cls: "border-pos/40 bg-pos/10 text-pos" },
  PRONO: { label: "Prono", icon: Crosshair, cls: "border-accent/40 bg-accent/10 text-accent" },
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
export function TicketOptions({ suggestions, agents, title = "Les 3 tickets proposés", hint = "rien n'est joué sans vous" }: { suggestions: TicketSuggestion[]; agents: { id: string; name: string; accent: string }[]; title?: string; hint?: string }) {
  const agent = new Map(agents.map((a) => [a.id, a]));
  return (
    <div className="rounded-2xl border border-line bg-surface px-4 py-4 sm:px-5">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-[11px] text-ink-3">{hint}</p>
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
                    {((s.risk !== "CARTE" && s.risk !== "PRONO") || title.startsWith("Avis de la fiche")) && <span className="text-[11px] text-ink-3">{title}</span>}
                    {s.result === "WON" && <span className="rounded-md border border-pos/40 bg-pos/10 px-1.5 py-0.5 text-[11px] font-semibold text-pos">Gagné</span>}
                    {s.result === "LOST" && <span className="rounded-md border border-neg/40 bg-neg/10 px-1.5 py-0.5 text-[11px] font-semibold text-neg">Perdu</span>}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <p className="data text-xl font-semibold leading-none">{formatOdds(s.odds)}</p>
                  <p className="mt-0.5 text-[10px] text-ink-3">cote</p>
                </div>
              </div>
              <ul className="mt-2 space-y-1.5">
                {s.legs.map((l) => (
                  <li key={l.id} className="flex items-baseline gap-2 text-sm">
                    <span className="min-w-0">
                      {l.result === "WON" ? <Check className="mr-1 inline size-3.5 text-pos" /> : l.result === "LOST" ? <X className="mr-1 inline size-3.5 text-neg" /> : null}
                      <span className="font-medium text-ink">{plainPick(l)}</span>
                      <span className="block truncate text-[11px] text-ink-3">{l.matchLabel}</span>
                    </span>
                    <span className="data ml-auto shrink-0 text-right text-xs text-ink-2">
                      {formatOdds(l.odds)}
                      {l.bookmaker && <span className="block text-[10px] text-ink-3">{l.bookmaker.replace(/ \(FR\)$/, "")}</span>}
                    </span>
                  </li>
                ))}
              </ul>
              {(p != null || ev != null) && (
                <p className="mt-2.5 text-[13px] leading-snug text-ink-2">
                  {p != null && <span className="font-medium text-ink">{plainChance(p)}</span>}
                  {p != null && ev != null && " · "}
                  {ev != null && plainValue(ev)}
                  {s.stake != null && (s.stake > 0 ? <> · <span className="text-pos">mise conseillée {money(s.stake)}</span></> : " · pas de mise conseillée")}
                </p>
              )}
              {reason && <p className="mt-1.5 text-xs leading-relaxed text-ink-3">{tidy(reason)}</p>}
              {v2 && (
                <details className="mt-2 text-[11px] text-ink-3">
                  <summary className="cursor-pointer list-none hover:text-ink-2">Détails des calculs ›</summary>
                  <div className="mt-2 space-y-2 rounded-lg border border-line bg-surface p-2.5">
                    {s.legs.map((l, i) => {
                      const ls = sup.legs[i];
                      return (
                        <div key={l.id}>
                          <p className="text-ink-2">{plainPick(l)}</p>
                          <p>
                            {l.marketProb != null && <>bookmakers {pct(l.marketProb)} · </>}
                            {l.modelProb != null && <>notre modèle {pct(l.modelProb)} · </>}
                            {l.estimatedProbability != null && <>retenu {pct(l.estimatedProbability)}</>}
                            {l.winamax && <span className="text-[#e5484d]"> · Winamax {formatOdds(l.winamax)}</span>}
                          </p>
                          {ls?.votes?.map((v) => {
                            const a = agent.get(v.agentId);
                            if (!a) return null;
                            return (
                              <p key={v.agentId} className="mt-0.5 flex items-start gap-1">
                                <AgentAvatar id={a.id} accent={a.accent} size="sm" className="size-4" />
                                {v.vote === "POUR" ? <Check className="mt-0.5 size-3 shrink-0 text-pos" /> : <X className="mt-0.5 size-3 shrink-0 text-neg" />}
                                <span>
                                  {a.name} : {tidy(v.reason)}
                                </span>
                              </p>
                            );
                          })}
                        </div>
                      );
                    })}
                    {ev != null && <p>Rentabilité attendue : {ev > 0 ? "+" : ""}{Math.round(ev * 100)} % par euro misé{sup.capital && s.stake ? ` · mise ¼ Kelly plafonnée à 2 % de ${money(sup.capital)}` : ""}.</p>}
                  </div>
                </details>
              )}
              <div className="mt-3 flex justify-end border-t border-line pt-3">
                {s.bet ? (
                  <span className="text-xs text-pos">Ajouté au bulletin</span>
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
        Cotes réelles des bookmakers agréés en France
        {suggestions.some((x) => x.legs.some((l) => l.bookmaker?.endsWith("(UK)"))) ? " ; celles marquées (UK) viennent de bookmakers britanniques (buteur, double chance, les deux équipes marquent) : vérifiez la cote chez votre opérateur avant de jouer" : ""}
        . Les chances sont calculées par l&apos;application, pas par l&apos;IA. Rien n&apos;est joué sans vous.
      </p>
    </div>
  );
}
