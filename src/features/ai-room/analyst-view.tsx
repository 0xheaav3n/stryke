import Link from "next/link";
import { AlertTriangle, ChevronDown, Info, Ticket } from "lucide-react";
import { TeamCrest } from "@/components/ui/team-crest";
import { formatOdds } from "@/lib/format";
import { cn } from "@/lib/cn";
import { TicketOptions } from "./ticket-options";
import { tidy } from "./chat-text";
import type { AnalystReport, ReportMatch } from "@/server/agents/analyst-report";

type Suggestion = Parameters<typeof TicketOptions>[0]["suggestions"][number];

const CONF = {
  forte: { label: "Confiance forte", cls: "border-pos/40 bg-pos/10 text-pos" },
  moyenne: { label: "Confiance moyenne", cls: "border-accent/40 bg-accent/10 text-accent" },
  faible: { label: "Confiance faible", cls: "border-warn/40 bg-warn/10 text-warn" },
} as const;

const time = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const pct = (p: number) => `${Math.round(p * 100)} %`;

/**
 * L'analyse du jour : la synthèse de l'analyste, le billet Betclic (simples puis combinés), puis chaque match
 * (avis, raisons, risque, chiffres clés). Les chances et les cotes viennent de l'application, pas de l'IA.
 */
export function AnalystView({
  report,
  suggestions,
  agents,
  verdict,
}: {
  report: AnalystReport;
  suggestions: Suggestion[];
  agents: { id: string; name: string; accent: string }[];
  verdict: { label: string; tone: string };
}) {
  const singles = suggestions.filter((s) => s.legs.length === 1);
  const combos = suggestions.filter((s) => s.legs.length > 1);
  const playable = report.matches.filter((m) => m.pick?.ok).length;
  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-line bg-surface p-4">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <span className="size-2 shrink-0 rounded-full" style={{ background: verdict.tone }} />
          {verdict.label}
        </p>
        {report.resume && <p className="mt-1.5 text-sm leading-relaxed text-ink-2">{tidy(report.resume)}</p>}
        <p className="mt-2 text-[11px] text-ink-3">
          {report.matches.length} match{report.matches.length > 1 ? "s" : ""} analysé{report.matches.length > 1 ? "s" : ""} · {playable} avec un pari retenu · cotes Betclic
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Ticket className="size-4 text-accent" /> Le billet Betclic
        </h2>
        <p className="-mt-1.5 text-[11px] leading-relaxed text-ink-3">
          Notre fournisseur de cotes ne reçoit de Betclic que le résultat du match (victoire, nul) : les autres paris (buts, buteurs) ne peuvent pas encore être proposés à sa cote.
        </p>
        {singles.length > 0 && <TicketOptions suggestions={singles} agents={agents} title={`Simples (${singles.length})`} hint="un pari par match" />}
        {combos.length > 0 && <TicketOptions suggestions={combos} agents={agents} title={`Combinés (${combos.length})`} hint="du plus sûr au plus osé" />}
        {!singles.length && !combos.length && (
          <p className="rounded-2xl border border-line bg-surface p-4 text-sm text-ink-2">
            Rien à jouer aujourd&apos;hui : aucun pari ne réunit assez de chances à une cote Betclic correcte. Mieux vaut passer son tour.
          </p>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Match par match</h2>
        <ul className="space-y-2">
          {report.matches.map((m) => (
            <li key={m.ref}>
              <MatchRow m={m} />
            </li>
          ))}
        </ul>
      </section>

      {report.notes.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-line bg-surface-2/40 px-3 py-2.5 text-[11px] leading-relaxed text-ink-3">
          <Info className="mt-0.5 size-3.5 shrink-0" />
          <span>{report.notes.join(" ")}</span>
        </div>
      )}
    </div>
  );
}

function MatchRow({ m }: { m: ReportMatch }) {
  const conf = CONF[m.confiance] ?? CONF.moyenne;
  return (
    <details className="group rounded-2xl border border-line bg-surface">
      <summary className="cursor-pointer list-none px-3.5 py-3">
        <div className="flex items-center gap-2 text-[11px] text-ink-3">
          <span className="data text-ink-2">{time(m.kickoff)}</span>
          <span className="truncate">{m.competition}</span>
          <ChevronDown className="ml-auto size-4 shrink-0 transition-transform group-open:rotate-180" />
        </div>
        <div className="mt-1.5 flex items-center gap-2">
          <TeamCrest src={m.home.crest} short={m.home.shortName} name={m.home.name} />
          <span className="min-w-0 text-sm font-medium leading-tight">
            {m.home.name} <span className="text-ink-3">–</span> {m.away.name}
          </span>
          <TeamCrest src={m.away.crest} short={m.away.shortName} name={m.away.name} className="ml-auto" />
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          {m.pick ? (
            <span className={cn("min-w-0 text-[13px] font-semibold leading-tight", !m.pick.ok && "text-ink-3 line-through")}>{m.pick.label}</span>
          ) : (
            <span className="text-[13px] text-ink-3">{m.betclic ? "Rien à jouer" : "Pas de cote Betclic"}</span>
          )}
          {m.pick && (
            <span className="data shrink-0 text-sm font-semibold">
              {formatOdds(m.pick.odds)}
              <span className="ml-1 text-[11px] font-normal text-ink-3">{pct(m.pick.p)}</span>
            </span>
          )}
        </div>
      </summary>
      <div className="space-y-2.5 border-t border-line px-3.5 py-3 text-[13px] leading-relaxed">
        <p className="text-ink">{tidy(m.avis)}</p>
        <span className={cn("inline-flex rounded-md border px-1.5 py-0.5 text-[11px] font-medium", conf.cls)}>{conf.label}</span>
        {m.pick && !m.pick.ok && <p className="text-xs text-warn">Pari écarté par le contrôle : cote Betclic trop basse ou chance insuffisante.</p>}
        {m.raisons.length > 0 && (
          <ul className="space-y-1">
            {m.raisons.map((r, i) => (
              <li key={i} className="border-l-2 border-accent/50 pl-2 text-xs text-ink-2">
                {tidy(r)}
              </li>
            ))}
          </ul>
        )}
        {m.risque && (
          <p className="flex items-start gap-1.5 text-xs text-ink-2">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warn" /> {tidy(m.risque)}
          </p>
        )}
        {m.fiche && (
          <div className="flex items-center gap-3 rounded-lg bg-surface-2 px-3 py-2">
            <span className="figure text-2xl font-semibold leading-none text-accent">{m.fiche.headline.value}</span>
            <span className="min-w-0 text-xs leading-tight">
              <span className="block text-[10px] font-medium uppercase tracking-wide text-accent">{m.fiche.headline.context}</span>
              {m.fiche.headline.label}
            </span>
          </div>
        )}
        {m.facts.length > 0 && (
          <details className="text-xs">
            <summary className="cursor-pointer list-none text-ink-3 hover:text-ink-2">Chiffres clés ›</summary>
            <ul className="mt-1.5 space-y-1 text-ink-2">
              {m.facts.map((f, i) => (
                <li key={i}>• {f}</li>
              ))}
            </ul>
          </details>
        )}
        <Link href={`/matches/${encodeURIComponent(m.matchId)}`} className="inline-block text-xs text-accent hover:underline">
          Fiche du match ›
        </Link>
      </div>
    </details>
  );
}
