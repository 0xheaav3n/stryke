import Link from "next/link";
import { Check, ChevronDown, Clock, Database, ShieldAlert } from "lucide-react";
import { type Consultant } from "./consultants";
import { BeatsPlayer, CastBench, Reveal, VerdictWord, type Seat } from "./lab-motion";
import { CountUp } from "@/components/ui/count-up";
import { TeamCrest } from "@/components/ui/team-crest";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format";
import { legPick } from "@/features/bankroll/combo";
import { formatRange, probRange, type ScanVerdict } from "@/server/agents/day-scan";
import type { AnalystReportV2, ReportBet, ReportMatchV2 } from "@/server/agents/analyst-report";
import type { DayScanRow } from "@/server/services/day-scan";

/*
 * Surface du Lab (fiche du 17 décembre) : un verdict géant, trois temps de raisonnement, le billet seulement s'il y a
 * une opportunité, puis le scan complet du jour. Les chiffres restent dans des panneaux repliés.
 */

const HM = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const DAY = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });
const n2 = (x: number) => x.toFixed(2).replace(".", ",");
const pct = (p: number) => `${Math.round(p * 100)} %`;
const pct1 = (p: number) => `${(Math.round(p * 1000) / 10).toString().replace(".", ",")} %`;

const CHIP: Record<ScanVerdict, { label: string; cls: string }> = {
  JOUER: { label: "Jouer", cls: "border-pos/50 bg-pos/15 text-pos" },
  A_VERIFIER: { label: "À vérifier", cls: "border-accent/50 bg-accent/10 text-accent" },
  ATTENDRE: { label: "Attendre", cls: "border-warn/50 bg-warn/15 text-warn" },
  PASSER: { label: "Passer", cls: "border-line-strong bg-surface-3 text-ink-2" },
  EN_COURS: { label: "En cours", cls: "border-neg/40 bg-neg/10 text-neg" },
  TERMINE: { label: "Terminé", cls: "border-line bg-surface-2 text-ink-3" },
};

/** Les trois temps, portés par trois consultants : le terrain, l'avocat du contre, le prix. */
const BEATS = [
  { key: "contexte", id: "SCOUT", who: "Scout", what: "Contexte" },
  { key: "contradiction", id: "CONTRARIAN", who: "Ghost", what: "Contradiction" },
  { key: "prix", id: "QUANT", who: "Vector", what: "Prix" },
] as const;

type Suggestion = {
  id: string;
  risk: string | null;
  odds: number;
  rationale: string;
  stake: number | null;
  bet: { id: string } | null;
  legs: { matchLabel: string; market: string; selection: string; odds: number; bookmaker: string | null; estimatedProbability: number | null }[];
};

// ---------------------------------------------------------------------------------------------------------------
// Verdict du jour

export function DayVerdict({
  report,
  agents,
  replaces,
}: {
  report: AnalystReportV2;
  agents: Consultant[];
  replaces: { at: Date; reason: string | null } | null;
}) {
  const plays = report.matches.filter((m) => m.verdict === "JOUER" && m.stake && m.pick).sort((a, b) => (b.stake ?? 0) - (a.stake ?? 0));
  const waits = report.matches.filter((m) => m.verdict === "ATTENDRE" && !m.blocked);
  const lead: ReportMatchV2 | undefined = plays[0] ?? waits[0] ?? closest(report.matches);
  const verdict = plays.length ? "JOUER" : waits.length ? "ATTENDRE" : "PASSER";
  const style = CHIP[verdict];
  const bet = lead ? (verdict === "JOUER" ? lead.pick : (lead.pick ?? lead.prono ?? null)) : null;
  return (
    <section aria-labelledby="verdict-du-jour" className="overflow-hidden rounded-3xl border border-line bg-surface">
      <div className="px-5 pb-5 pt-4 sm:px-6">
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-ink-3">
          <Clock className="size-3.5" aria-hidden />
          Billet du {DAY.format(new Date(report.createdAt))} · version de {HM.format(new Date(report.createdAt))}
          {replaces && (
            <span>
              · remplace celle de {HM.format(replaces.at)}
              {replaces.reason ? ` : ${replaces.reason}` : " (raison non précisée)"}
            </span>
          )}
        </p>
        <h2 id="verdict-du-jour" className="sr-only">
          Verdict du jour
        </h2>
        <div className="mt-3">
          <VerdictWord word={style.label.toUpperCase()} className="figure text-[56px] font-bold leading-none tracking-tight sm:text-7xl" tone={TONE[verdict]} glow={`${TONE[verdict]}33`} />
        </div>
        {verdict === "JOUER" && lead && bet ? (
          <>
            <p className="mt-3 text-xl font-semibold leading-tight">{bet.label}</p>
            <p className="mt-1 text-sm text-ink-2">
              {lead.label} · {HM.format(new Date(lead.kickoff))} · cote {n2(bet.odds)} chez {bet.bookmaker}
            </p>
            {plays.length > 1 && <p className="mt-1 text-sm text-ink-2">et {plays.length - 1} autre{plays.length > 2 ? "s" : ""} pari{plays.length > 2 ? "s" : ""} au billet ci-dessous</p>}
          </>
        ) : verdict === "ATTENDRE" && lead ? (
          <>
            <p className="mt-3 text-xl font-semibold leading-tight">{lead.label}</p>
            <p className="mt-1 text-sm text-ink-2">
              {HM.format(new Date(lead.kickoff))} · ce qui décidera : {lead.attente || "une information manquante"}
            </p>
          </>
        ) : (
          <>
            <p className="mt-3 text-xl font-semibold leading-tight">Pas de pari aujourd&apos;hui</p>
            <p className="mt-1 text-sm leading-relaxed text-ink-2">
              {report.resume.replace(/^rien à jouer aujourd'hui[ .:!,–-]*/i, "") || "Aucun prix ne paie assez la chance estimée. Une journée sans pari est un bon résultat."}
            </p>
          </>
        )}
      </div>

      <div className="border-t border-line bg-gradient-to-b from-surface-2/60 to-transparent px-3 pb-4 pt-5">
        <CastBench agents={agents} seats={seatsFor(verdict, lead ?? null, bet)} />
      </div>
      {lead && !lead.blocked && (lead.contexte || lead.contradiction || lead.prix) && (
        <div className="border-t border-line px-5 py-4 sm:px-6">
          {verdict === "PASSER" && <p className="mb-3 text-xs text-ink-3">Le match le plus proche d&apos;un pari : {lead.label}</p>}
          <Beats m={lead} agents={agents} />
          {lead.conclusion && (
            <p className="mt-4 flex items-start gap-2 rounded-xl border border-[#d8b45a]/30 bg-[#d8b45a]/[0.06] px-3 py-2.5 text-sm leading-relaxed">
              <span className="shrink-0 text-xs font-semibold text-[#e6c877]">Oracle</span>
              <span className="text-ink">{lead.conclusion}</span>
            </p>
          )}
        </div>
      )}
      {lead && bet && (
        <div className="border-t border-line px-5 py-1 sm:px-6">
          <Figures bet={bet} stake={verdict === "JOUER" ? lead.stake : null} capital={report.capital} />
        </div>
      )}
    </section>
  );
}

/** Jour sans pari : le match analysé dont le prix est le moins loin de la valeur. */
function closest(ms: ReportMatchV2[]) {
  const score = (m: ReportMatchV2) => (m.blocked ? -9 : ((m.pick ?? m.prono)?.ev ?? -5));
  return ms.slice().sort((a, b) => score(b) - score(a))[0];
}

const TONE = { JOUER: "#3DD68C", ATTENDRE: "#e8b13a", PASSER: "#e9ebee" } as const;

/**
 * Position de chaque consultant, tirée des chiffres (jamais inventée) : Atlas compare le modèle au marché, Vector
 * juge le prix, Scout apporte le terrain, Ghost porte l'objection (elle reste visible), Oracle donne le verdict.
 */
function seatsFor(verdict: "JOUER" | "ATTENDRE" | "PASSER", lead: ReportMatchV2 | null, bet: ReportBet | null): Seat[] {
  const atlas: Seat =
    !bet || bet.pModel === null
      ? { id: "DATA_SCIENTIST", say: "neutre", stance: "neutre" }
      : bet.pModel > bet.pMarket
        ? { id: "DATA_SCIENTIST", say: "pour", stance: "pour" }
        : { id: "DATA_SCIENTIST", say: "réservé", stance: "contre" };
  const vector: Seat = !bet ? { id: "QUANT", say: "neutre", stance: "neutre" } : !bet.refusal ? { id: "QUANT", say: "pour", stance: "pour" } : { id: "QUANT", say: "contre", stance: "contre" };
  return [
    atlas,
    { id: "SCOUT", say: "terrain", stance: "neutre" },
    { id: "CHAIRMAN", say: verdict.toLowerCase(), stance: "arbitre" },
    vector,
    { id: "CONTRARIAN", say: lead?.contradiction ? "contre" : "neutre", stance: lead?.contradiction ? "contre" : "neutre" },
  ];
}

function Beats({ m, agents, compact = false }: { m: ReportMatchV2; agents: Consultant[]; compact?: boolean }) {
  const beats = BEATS.filter((b) => m[b.key]).map((b) => ({ id: b.id, who: b.who, what: b.what, text: m[b.key] }));
  return <BeatsPlayer beats={beats} agents={agents} compact={compact} />;
}

/** Les chiffres d'un pari : toujours repliés, jamais sur la surface. */
function Figures({ bet, stake, capital }: { bet: ReportBet; stake?: number | null; capital?: number }) {
  return (
    <details className="smooth group/f">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium text-ink-2">
        <Database className="size-4" aria-hidden /> Les chiffres
        <ChevronDown className="ml-auto size-4 transition-transform group-open/f:rotate-180" aria-hidden />
      </summary>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 pb-3 text-sm sm:grid-cols-3">
        <Fig k="Pari étudié" v={bet.label} wide />
        <Fig k="Cote" v={`${n2(bet.odds)} · ${bet.bookmaker}`} />
        <Fig k="Relevée à" v={bet.fetchedAt ? HM.format(new Date(bet.fetchedAt)) : "heure inconnue"} />
        <Fig k="Chance estimée" v={formatRange(probRange(bet))} />
        <Fig k="Selon le marché" v={`${pct(bet.pMarket)} (marge retirée)`} />
        <Fig k="Selon le modèle" v={bet.pModel !== null ? pct(bet.pModel) : "indisponible"} />
        <Fig k="Gain moyen attendu" v={`${bet.ev >= 0 ? "+" : ""}${pct1(bet.ev)} par euro misé`} />
        <Fig k="Cote minimale" v={n2(bet.minOdds)} />
        {stake ? <Fig k="Mise" v={`${formatMoney(stake)}${capital ? ` (${pct1(stake / capital)} du capital)` : ""}`} /> : null}
      </dl>
      <p className="pb-3 text-xs text-ink-3">Vérifié : cotes et résultats relevés. Estimé : chances (75 % marché, 25 % modèle statistique).</p>
    </details>
  );
}

function Fig({ k, v, wide = false }: { k: string; v: string; wide?: boolean }) {
  return (
    <div className={cn("min-w-0", wide && "col-span-2 sm:col-span-3")}>
      <dt className="text-xs text-ink-3">{k}</dt>
      <dd className="data truncate">{v}</dd>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Billet : seulement s'il y a une opportunité

export function DayTicket({ suggestions, capital, report }: { suggestions: Suggestion[]; capital: number; report?: AnalystReportV2 | null }) {
  const labelOf = (l: Suggestion["legs"][number]) =>
    report?.matches.flatMap((m) => (m.pick ? [m.pick] : [])).find((b) => b.market === l.market && b.selection === l.selection && report.matches.some((m) => m.pick === b && m.label === l.matchLabel))?.label ?? legPick(l.matchLabel, l.market, l.selection);
  const bets = suggestions.filter((s) => s.risk === "CARTE" && (s.stake ?? 0) > 0);
  if (!bets.length) return null;
  const exposure = bets.reduce((a, s) => a + (s.stake ?? 0), 0);
  return (
    <section aria-labelledby="billet" className="space-y-3">
      <h2 id="billet" className="text-lg font-semibold tracking-tight">
        Le billet
      </h2>
      <ul className="space-y-2">
        {bets.map((s, i) => {
          const l = s.legs[0]!;
          const stake = s.stake ?? 0;
          return (
            <li key={s.id}>
              <Reveal index={i}>
                <div className="overflow-hidden rounded-2xl border border-pos/35 bg-gradient-to-br from-pos/[0.07] via-surface to-surface shadow-[0_18px_50px_-30px_rgba(61,214,140,0.45)]">
                  <div className="flex items-start justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-pos">Simple · {l.bookmaker ?? "cote relevée"}</p>
                      <p className="mt-1 text-lg font-semibold leading-tight">{labelOf(l)}</p>
                      <p className="mt-0.5 text-sm text-ink-2">{l.matchLabel}</p>
                    </div>
                    <p className="data shrink-0 rounded-xl border border-line bg-bg/60 px-3 py-1.5 text-2xl font-semibold">{n2(s.odds)}</p>
                  </div>
                  <p className="px-4 pb-4 text-sm leading-relaxed text-ink-2">{s.rationale}</p>
                  <dl className="ticket-cut mx-0 grid grid-cols-[1fr_1fr_auto] items-end gap-3 px-4 pb-4 pt-4 text-sm">
                    <div>
                      <dt className="text-xs text-ink-3">Mise</dt>
                      <dd className="data text-base font-semibold">
                        <CountUp value={formatMoney(stake)} />
                      </dd>
                      <dd className="text-xs text-ink-3">{pct1(stake / capital)} du capital</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-ink-3">Retour si gagné</dt>
                      <dd className="data text-base font-semibold text-pos">
                        <CountUp value={formatMoney(stake * s.odds)} />
                      </dd>
                    </div>
                    <div>
                      {s.bet ? (
                        <span className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-pos">
                          <Check className="size-4" aria-hidden /> Validé
                        </span>
                      ) : (
                        <Link href={`/bankroll?suggestion=${s.id}#nouveau-pari`} className="btn-primary sheen inline-flex min-h-11 items-center rounded-xl bg-accent px-5 text-sm font-semibold text-bg">
                          Valider
                        </Link>
                      )}
                    </div>
                  </dl>
                </div>
              </Reveal>
            </li>
          );
        })}
      </ul>
      <dl className="grid grid-cols-3 gap-2 rounded-2xl border border-line bg-surface-2/50 p-4 text-sm">
        <div>
          <dt className="text-xs text-ink-3">Exposition du jour</dt>
          <dd className="data font-semibold">{formatMoney(exposure)}</dd>
          <dd className="text-xs text-ink-3">{pct1(exposure / capital)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-3">Réserve</dt>
          <dd className="data font-semibold">{formatMoney(capital - exposure)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-3">Pire cas</dt>
          <dd className="data font-semibold text-neg">−{formatMoney(exposure)}</dd>
        </div>
      </dl>
      <p className="text-xs text-ink-3">Capital suivi {formatMoney(capital)} · argent fictif · rien n&apos;est joué sans votre validation.</p>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Scan complet du jour

export function DayScan({ day, rows, agents }: { day: "today" | "tomorrow"; rows: DayScanRow[]; agents: Consultant[] }) {
  const count = (v: ScanVerdict) => rows.filter((r) => r.verdict === v).length;
  const parts = [
    count("JOUER") && `${count("JOUER")} à jouer`,
    count("A_VERIFIER") && `${count("A_VERIFIER")} à vérifier`,
    count("ATTENDRE") && `${count("ATTENDRE")} à attendre`,
    count("PASSER") && `${count("PASSER")} sans pari`,
    count("EN_COURS") + count("TERMINE") && `${count("EN_COURS") + count("TERMINE")} commencés ou finis`,
  ].filter(Boolean);
  return (
    <section aria-labelledby="scan" className="space-y-3">
      <div>
        <h2 id="scan" className="text-lg font-semibold tracking-tight">
          Scan {day === "today" ? "du jour" : "de demain"}
        </h2>
        <p className="text-sm text-ink-3">
          {rows.length ? `${rows.length} match${rows.length > 1 ? "s" : ""}, aucun caché · ${parts.join(" · ")}` : "Aucun match des compétitions suivies."}
        </p>
      </div>
      {rows.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          {rows.map((r, i) => (
            <li key={r.matchId}>
              <Reveal index={i}>
                <ScanRow r={r} agents={agents} />
              </Reveal>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ScanRow({ r, agents }: { r: DayScanRow; agents: Consultant[] }) {
  const chip = CHIP[r.verdict];
  const done = r.verdict === "EN_COURS" || r.verdict === "TERMINE";
  return (
    <details className="smooth group">
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3">
        <span className="data w-11 shrink-0 text-sm text-ink-2">{r.score ? `${r.score.home}-${r.score.away}` : HM.format(new Date(r.kickoff))}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-[15px] font-medium leading-tight">
            <TeamCrest src={r.home.crest} short={r.home.shortName} name={r.home.name} size="xs" />
            <span className="truncate">
              {r.home.shortName} – {r.away.shortName}
            </span>
          </span>
          <span className={cn("mt-0.5 block truncate text-[13px]", done ? "text-ink-3" : "text-ink-2")}>
            {done || !r.angle ? r.competition : `${r.angle.label} · ${n2(r.angle.odds)}`}
          </span>
        </span>
        <span className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-semibold", chip.cls)}>
          {(r.verdict === "JOUER" || r.verdict === "EN_COURS") && (
            <span className="relative flex size-1.5" aria-hidden>
              <span className="absolute inset-0 animate-ping rounded-full bg-current opacity-60 motion-reduce:hidden" />
              <span className="relative size-1.5 rounded-full bg-current" />
            </span>
          )}
          {chip.label}
        </span>
        <ChevronDown className="size-4 shrink-0 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-3 px-4 pb-4">
        <p className="text-xs text-ink-3">
          {r.home.name} – {r.away.name} · {r.competition}
          {r.analysed ? " · étudié par l'analyste" : " · verdict calculé, sans l'analyste"}
        </p>
        {r.report?.blocked && (
          <p className="flex items-start gap-1.5 rounded-lg border border-warn/30 bg-warn/[0.06] px-3 py-2 text-sm text-warn">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> Publication bloquée : {r.report.blocked}.
          </p>
        )}
        <p className="text-sm leading-relaxed">{r.reason}</p>
        {r.stake ? <p className="text-sm">Mise conseillée : <span className="font-semibold">{formatMoney(r.stake)}</span></p> : null}
        {r.report && !r.report.blocked && <Beats m={r.report} agents={agents} />}
        {r.angle && <Figures bet={r.angle} stake={r.stake} />}
        {r.report && r.report.data.length > 0 && (
          <details className="smooth group/d">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium text-ink-2">
              <Database className="size-4" aria-hidden /> Le dossier du match
              <ChevronDown className="ml-auto size-4 transition-transform group-open/d:rotate-180" aria-hidden />
            </summary>
            <div className="space-y-2.5 pb-2 text-sm">
              {r.report.data.map((d) => (
                <div key={d.title}>
                  <p className="text-xs font-medium text-ink-3">{d.title}</p>
                  <ul className="mt-0.5 space-y-0.5 text-ink-2">
                    {d.lines.map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </details>
        )}
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          <Link href={`/matches/${encodeURIComponent(r.matchId)}`} className="inline-flex min-h-11 items-center text-sm font-medium text-accent">
            Fiche du match ›
          </Link>
          {!done && !r.analysed && (
            <Link href={`/lab?match=${encodeURIComponent(r.matchId)}#analyser`} className="inline-flex min-h-11 items-center text-sm font-medium text-accent">
              Faire analyser ce match ›
            </Link>
          )}
        </div>
      </div>
    </details>
  );
}
