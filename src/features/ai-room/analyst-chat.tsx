import Link from "next/link";
import { ChevronDown, Clock, Database, ShieldAlert, Ticket } from "lucide-react";
import { ConsultantFace, type Consultant } from "./consultants";
import { TicketOptions } from "./ticket-options";
import { TeamCrest } from "@/components/ui/team-crest";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format";
import type { AnalystReportV2, ReportBet, ReportMatchV2, Verdict } from "@/server/agents/analyst-report";

type Suggestion = Parameters<typeof TicketOptions>[0]["suggestions"][number];

const n2 = (x: number) => x.toFixed(2).replace(".", ",");
const pct = (p: number) => `${Math.round(p * 100)} %`;
const STAMP = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const HM = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

export const VERDICT_STYLE: Record<Verdict, { label: string; cls: string; dot: string }> = {
  JOUER: { label: "JOUER", cls: "bg-pos/15 text-pos border-pos/40", dot: "#3DD68C" },
  ATTENDRE: { label: "ATTENDRE", cls: "bg-warn/15 text-warn border-warn/40", dot: "#e0a72e" },
  PASSER: { label: "PASSER", cls: "bg-surface-3 text-ink-2 border-line-strong", dot: "#8b8f98" },
};
const ORDER: Record<Verdict, number> = { JOUER: 0, ATTENDRE: 1, PASSER: 2 };

const VOICES = [
  { key: "contexte", id: "SCOUT", who: "Scout", what: "Contexte" },
  { key: "contradiction", id: "CONTRARIAN", who: "Contrarian", what: "Contradiction" },
  { key: "prix", id: "QUANT", who: "Quant", what: "Prix" },
] as const;

/**
 * Une analyse de l'analyste, en conversation : la demande, la réponse (verdict lisible en 5 secondes),
 * les trois voix (contexte, contradiction, prix), la conclusion, et les chiffres dans un panneau replié.
 */
export function AnalystChat({
  report,
  suggestions,
  agents,
  replaces,
}: {
  report: AnalystReportV2;
  suggestions: Suggestion[];
  agents: Consultant[];
  replaces?: { at: Date; reason: string | null } | null;
}) {
  const face = (id: string) => agents.find((a) => a.id === id) ?? { id, name: id, accent: "#a1a1aa" };
  const analyst = { ...face("CHAIRMAN"), name: "Analyste" };
  const daily = report.kind === "daily";
  const matches = report.matches.slice().sort((a, b) => ORDER[a.verdict] - ORDER[b.verdict] || a.kickoff.localeCompare(b.kickoff));
  const ticket = suggestions.filter((s) => s.risk === "CARTE");
  const pronos = suggestions.filter((s) => s.risk === "PRONO").sort((a, b) => (b.legs[0]?.estimatedProbability ?? 0) - (a.legs[0]?.estimatedProbability ?? 0));
  const playCount = report.matches.filter((m) => m.verdict === "JOUER" && m.stake).length;
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-1.5 text-[11px] text-ink-3">
        <Clock className="size-3" /> Analyse de référence · {STAMP.format(new Date(report.createdAt))}
        {replaces && (
          <span>
            {" "}
            · remplace celle de {HM.format(replaces.at)}
            {replaces.reason ? ` (${replaces.reason})` : ""}
          </span>
        )}
      </p>

      {/* la demande */}
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-accent/15 px-3.5 py-2 text-sm">
          {daily ? "Quel est le billet du jour ?" : `Analyse ${report.matches[0]?.label ?? "ce match"}.`}
          {report.idea && <span className="block text-[12px] text-ink-2">Mon idée : {report.idea.label}</span>}
        </div>
      </div>

      {/* la réponse */}
      <div className="flex items-start gap-2.5">
        <ConsultantFace c={analyst} />
        <div className="min-w-0 flex-1 space-y-2 rounded-2xl rounded-tl-md border border-line bg-surface px-3.5 py-3">
          <p className="text-[11px] font-semibold" style={{ color: analyst.accent }}>
            Analyste
          </p>
          {daily && (
            <p className={cn("text-base font-semibold", playCount ? "text-pos" : "text-ink")}>
              {playCount ? `${playCount} pari${playCount > 1 ? "s" : ""} de valeur` : "Aucun pari de valeur aujourd'hui"}
              {pronos.length > 0 && <span className="text-accent"> · {pronos.length} prono{pronos.length > 1 ? "s" : ""}</span>}
            </p>
          )}
          {report.resume && <p className="text-sm leading-snug text-ink-2">{daily ? report.resume.replace(/^rien à jouer aujourd'hui[ .:!,–-]*/i, "") : report.resume}</p>}
          {report.idea && <IdeaVerdict idea={report.idea} />}
        </div>
      </div>

      {daily && ticket.length > 0 && (
        <section className="space-y-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Ticket className="size-4 text-accent" /> Billet du jour
            <span className="text-[11px] font-normal text-ink-3">au moins 3 % d&apos;avance, avec l&apos;accord du modèle · rien n&apos;est joué sans vous</span>
          </h3>
          <TicketOptions suggestions={ticket} agents={agents} title={`Simples (${ticket.length})`} hint="mise selon l'avance mesurée, 2 % du capital suivi au plus" />
        </section>
      )}

      {daily && pronos.length > 0 && (
        <section className="space-y-2">
          <TicketOptions
            suggestions={pronos}
            agents={agents}
            title={`Pronos du jour (${pronos.length})`}
            hint="le résultat le plus défendable de chaque match · sans avantage de prix mesuré · mise réduite"
          />
        </section>
      )}

      <ul className="space-y-2">
        {matches.map((m) => (
          <li key={m.ref}>
            <MatchVerdict m={m} agents={agents} open={!daily || m.verdict !== "PASSER"} />
          </li>
        ))}
      </ul>
      {!daily && suggestions.length > 0 && <TicketOptions suggestions={suggestions} agents={agents} title="Valider ce pari" hint="mise selon l'avance mesurée, 2 % du capital suivi au plus" />}
      {report.notes.length > 0 && (
        <ul className="space-y-1 text-[11px] text-ink-3">
          {report.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function IdeaVerdict({ idea }: { idea: NonNullable<AnalystReportV2["idea"]> }) {
  const good = idea.bet && !idea.bet.refusal;
  return (
    <div className={cn("rounded-xl border px-3 py-2 text-[13px]", good ? "border-pos/30 bg-pos/[0.06]" : "border-warn/30 bg-warn/[0.06]")}>
      <p className="font-medium">
        Ton idée : {idea.label} {idea.bet ? `· cote ${n2(idea.bet.odds)}` : ""} — {good ? "elle tient au prix proposé" : "pas au bon prix"}
      </p>
      {idea.bet?.refusal && <p className="mt-0.5 text-[12px] text-ink-2">{idea.bet.refusal}.</p>}
      {idea.avis && <p className="mt-0.5 text-[12px] text-ink-2">{idea.avis}</p>}
      {idea.alternative && (
        <p className="mt-1 text-[12px]">
          Alternative avec de la valeur : <span className="font-semibold">{idea.alternative.label}</span> · cote {n2(idea.alternative.odds)} chez {idea.alternative.bookmaker} (minimum {n2(idea.alternative.minOdds)})
        </p>
      )}
    </div>
  );
}

function MatchVerdict({ m, agents, open }: { m: ReportMatchV2; agents: Consultant[]; open: boolean }) {
  const v = VERDICT_STYLE[m.verdict];
  const face = (id: string) => agents.find((a) => a.id === id) ?? { id, name: id, accent: "#a1a1aa" };
  return (
    <details open={open} className="group rounded-2xl border border-line bg-surface">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-3.5 py-3">
        <span className={cn("shrink-0 rounded-md border px-2 py-1 text-[11px] font-bold tracking-wide", v.cls)}>{v.label}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold leading-tight">{m.titre || m.label}</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-ink-3">
            <TeamCrest src={m.home.crest} short={m.home.shortName} name={m.home.name} size="xs" />
            <span className="truncate">
              {m.label} · {HM.format(new Date(m.kickoff))}
            </span>
          </span>
          {m.verdict !== "JOUER" && m.prono && (
            <span className="mt-1 block truncate text-[12px] font-medium text-accent">
              Prono : {m.prono.label} · {n2(m.prono.odds)}
            </span>
          )}
        </span>
        <ChevronDown className="size-4 shrink-0 text-ink-3 transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-2.5 border-t border-line px-3.5 py-3">
        {m.blocked && (
          <p className="flex items-start gap-1.5 rounded-lg border border-warn/30 bg-warn/[0.06] px-2.5 py-2 text-[12px] text-warn">
            <ShieldAlert className="mt-0.5 size-3.5 shrink-0" /> Publication bloquée : {m.blocked}.
          </p>
        )}
        {!m.blocked && (
          <ul className="space-y-2">
            {VOICES.map((x) =>
              m[x.key] ? (
                <li key={x.key} className="flex items-start gap-2">
                  <ConsultantFace c={face(x.id)} size={26} />
                  <p className="min-w-0 text-[13px] leading-snug">
                    <span className="text-[11px] font-semibold" style={{ color: face(x.id).accent }}>
                      {x.what} · {x.who}
                    </span>
                    <br />
                    <span className="text-ink-2">{m[x.key]}</span>
                  </p>
                </li>
              ) : null,
            )}
          </ul>
        )}
        <Conclusion m={m} />
        <DataPanel m={m} />
        <Link href={`/matches/${encodeURIComponent(m.matchId)}`} className="inline-block text-[12px] font-medium text-accent">
          Fiche du match ›
        </Link>
      </div>
    </details>
  );
}

function Conclusion({ m }: { m: ReportMatchV2 }) {
  const p = m.pick;
  return (
    <div className="rounded-xl bg-surface-2/60 px-3 py-2 text-[13px]">
      {m.verdict === "JOUER" && p && m.stake ? (
        <p>
          <span className="font-semibold text-pos">Jouer {p.label}</span> · cote {n2(p.odds)} chez {p.bookmaker}, minimum acceptable {n2(p.minOdds)} · mise conseillée{" "}
          <span className="font-semibold">{formatMoney(m.stake)}</span>
        </p>
      ) : m.prono ? (
        <p>
          <span className="font-semibold text-accent">Prono : {m.prono.label}</span> · cote {n2(m.prono.odds)} chez {m.prono.bookmaker} · {pct(m.prono.p)} de chance
          {m.prono.refusal ? <span className="text-ink-3"> · sans avantage de prix mesuré</span> : null}
          {m.pronoStake ? <> · mise réduite <span className="font-semibold">{formatMoney(m.pronoStake)}</span></> : null}
        </p>
      ) : null}
      {m.verdict === "ATTENDRE" ? (
        <p>
          <span className="font-semibold text-warn">Ce qui décidera :</span> {m.attente || "information non précisée"}
        </p>
      ) : null}
      {m.conclusion && <p className="text-ink-2">{m.conclusion}</p>}
    </div>
  );
}

function BetRow({ b }: { b: ReportBet }) {
  return (
    <li className={cn("flex items-baseline justify-between gap-2", !b.fr && "opacity-50")}>
      <span className="min-w-0">
        {b.label}
        <span className="block text-[10px] text-ink-3">
          {b.fr ? b.bookmaker : "non jouable en France"}
          {b.fetchedAt ? ` · relevée à ${HM.format(new Date(b.fetchedAt))}` : ""} · marché {pct(b.pMarket)} · modèle {b.pModel !== null ? pct(b.pModel) : "absent"}
          {b.refusal ? ` · ${b.refusal}` : " · jouable"}
        </span>
      </span>
      <span className="data shrink-0 text-right">
        {n2(b.odds)}
        <span className="block text-[10px] text-ink-3">
          {pct(b.p)} · min {n2(b.minOdds)}
        </span>
      </span>
    </li>
  );
}

function DataPanel({ m }: { m: ReportMatchV2 }) {
  return (
    <details className="group/d rounded-xl border border-line">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2 text-[12px] font-medium text-ink-2">
        <Database className="size-3.5" /> Données
        <ChevronDown className="ml-auto size-3.5 transition-transform group-open/d:rotate-180" />
      </summary>
      <div className="space-y-2.5 border-t border-line px-3 py-2.5 text-[12px]">
        {m.data
          .filter((d) => d.title !== "Cotes et probabilités")
          .map((d) => (
            <div key={d.title}>
              <p className="text-[11px] font-medium text-ink-3">{d.title}</p>
              <ul className="mt-0.5 space-y-0.5 text-ink-2">
                {d.lines.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            </div>
          ))}
        <div>
          <p className="text-[11px] font-medium text-ink-3">Cotes et probabilités (chance = 75 % marché + 25 % modèle)</p>
          {m.bets.length ? (
            <ul className="mt-1 space-y-1.5">
              {m.bets.map((b) => (
                <BetRow key={b.ref} b={b} />
              ))}
            </ul>
          ) : (
            <p className="text-ink-2">Aucune cote exploitable.</p>
          )}
        </div>
      </div>
    </details>
  );
}
