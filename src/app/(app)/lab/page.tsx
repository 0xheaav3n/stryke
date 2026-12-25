import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { AlertTriangle, ChevronDown, History, Layers, MessagesSquare, Radio, Search, Sparkles, Ticket, WifiOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { legPick } from "@/features/bankroll/combo";
import { formatDateTime, formatOdds } from "@/lib/format";
import { cn } from "@/lib/cn";
import { getAiRoom, getAnalyzableMatches } from "@/server/services/ai-room";
import { DebateNews, DebateVersion, ImpactAlerts } from "@/features/news/debate-news";
import { LiveDebate } from "@/features/ai-room/live-debate";
import { isServerless } from "@/server/runtime";
import { AnalystRunner } from "@/features/ai-room/analyst-runner";
import { AnalystView } from "@/features/ai-room/analyst-view";
import { AnalystChat } from "@/features/ai-room/analyst-chat";
import { MatchAnalysisForm } from "@/features/ai-room/match-analysis-form";
import { ANALYST_MODE } from "@/server/agents/analyst";
import { readReport, type TableMatch } from "@/server/agents/analyst-report";
import { TableWindow } from "@/features/ai-room/table-window";
import { StadiumBackdrop } from "@/features/ai-room/stadium-backdrop";
import { DayBillet, OpenTableButton, SlipBoard } from "@/features/ai-room/lab-billet";
import { poolOf } from "@/features/ai-room/pool";
import { AddPick } from "@/features/ai-room/add-pick";
import { TableThinking } from "@/features/ai-room/lab-motion";
import { DailyLauncher } from "@/features/ai-room/daily-launcher";
import { TicketOptions } from "@/features/ai-room/ticket-options";
import { LabRecord } from "@/features/ai-room/lab-record-card";
import { LabScoreCard } from "@/features/ai-room/lab-score-card";
import { ToSlipButton } from "@/features/bankroll/to-slip-button";
import { DayReviewCard } from "@/features/ai-room/day-review-card";
import { getDayReview } from "@/server/services/day-review";
import { DebateChat } from "@/features/ai-room/debate-chat";
import { ScanSection } from "@/features/ai-room/scan-section";
import { AutoDaily } from "@/features/ai-room/auto-daily";
import { currentCapital, dailyInfo, parisDayBounds } from "@/server/agents/orchestrator";
import { tidy } from "@/features/ai-room/chat-text";
import { formatDay } from "@/lib/format";
import { Reveal } from "@/components/ui/reveal";

export const metadata = { title: "Lab" };

const VERDICT: Record<string, { label: string; className: string; tone: string }> = {
  NO_OPPORTUNITY: { label: "Rien à jouer", className: "border-line-strong bg-surface-3 text-ink", tone: "#a4a7ae" },
  OPPORTUNITY: { label: "Bonne affaire repérée", className: "border-pos/40 bg-pos/10 text-pos", tone: "#3DD68C" },
  OPTIONS: { label: "3 tickets proposés · pas de bonne affaire nette", className: "border-accent/40 bg-accent/10 text-ink", tone: "#C5F368" },
  INCONCLUSIVE: { label: "Non concluant", className: "border-warn/40 bg-warn/10 text-warn", tone: "#e0a72e" },
  SUSPENDED: { label: "Analyse suspendue · information attendue", className: "border-warn/40 bg-warn/10 text-warn", tone: "#e8b13a" },
};
const DEBATE_STATUS: Record<string, { label: string; tone: string }> = {
  RUNNING: { label: "en cours", tone: "#ef6b6c" },
  CANCELLED: { label: "arrêté", tone: "#6c7079" },
  ERROR: { label: "erreur", tone: "#e0a72e" },
};

export default function AiRoomPage({ searchParams }: { searchParams: Promise<{ match?: string; table?: string; vue?: string }> }) {
  return (
    <div className="relative">
      <StadiumBackdrop className="absolute -inset-x-4 -top-5 h-[400px] opacity-80 sm:-inset-x-6 lg:-inset-x-10 lg:-top-10" />
      <div aria-hidden className="pointer-events-none absolute -inset-x-4 -top-5 h-48 bg-gradient-to-b from-bg/80 to-transparent sm:-inset-x-6 lg:-inset-x-10 lg:-top-10" />
      <div className="relative mx-auto max-w-2xl">
        <div className="mb-5">
          <h1 className="text-[32px] font-semibold leading-[1.05] sm:text-4xl">Lab</h1>
          <p className="mt-1 text-sm text-ink-2">Les consultants étudient chaque match et proposent un pronostic. Tu choisis ce que tu joues.</p>
        </div>
        <Reveal
          fallback={
            <div className="space-y-4">
              <Skeleton className="h-64 rounded-3xl" />
              <Skeleton className="h-96" />
            </div>
          }
        >
          <AiRoomContent searchParams={searchParams} />
        </Reveal>
      </div>
    </div>
  );
}

type LabData = Awaited<ReturnType<typeof getAiRoom>>;
type Debate = LabData["debates"][number];
type Agents = { id: string; name: string; accent: string }[];

/** « 18–20 déc. » : jours des matchs analysés. */
function matchDays(d: Debate) {
  const kicks = d.matchLinks.map((l) => l.match.kickoff).concat(d.match ? [d.match.kickoff] : []);
  if (!kicks.length) return "";
  const days = [...new Set(kicks.sort((a, b) => a.getTime() - b.getTime()).map((k) => formatDay(k)))];
  return days.length > 1 ? `${days[0]} → ${days[days.length - 1]}` : days[0]!;
}
const matchNames = (d: Debate) =>
  d.matchLinks.length ? d.matchLinks.map((l) => `${l.match.homeTeam.name} – ${l.match.awayTeam.name}`) : d.match ? [`${d.match.homeTeam.name} – ${d.match.awayTeam.name}`] : [];

function verdictOf(d: Debate) {
  if (d.mode === ANALYST_MODE && d.status === "CLOSED" && d.versions.length) return { label: `Remplacée${d.versions[0]!.changeNote ? ` · ${d.versions[0]!.changeNote}` : ""}`, tone: "#6c7079" };
  if (d.mode === ANALYST_MODE && d.status === "CLOSED" && d.verdict === "OPTIONS") return { label: "Billet proposé · pas de bonne affaire nette", tone: "#C5F368" };
  if (DEBATE_STATUS[d.status]) return { label: d.status === "RUNNING" ? "En cours" : DEBATE_STATUS[d.status].label, tone: DEBATE_STATUS[d.status].tone };
  return { label: d.verdict ? VERDICT[d.verdict]?.label ?? d.verdict : "—", tone: d.verdict ? VERDICT[d.verdict]?.tone ?? "#a4a7ae" : "#a4a7ae" };
}

/** État d'une analyse de la table (v3) en cours : les matchs déjà passés devant les consultants. */
function tableProgress(d: Debate): TableMatch[] | null {
  try {
    const st = JSON.parse(d.state ?? "{}") as { v?: number; done?: Record<string, TableMatch> };
    return st.v === 3 ? Object.values(st.done ?? {}) : null;
  } catch {
    return null;
  }
}

async function AiRoomContent({ searchParams }: { searchParams: Promise<{ match?: string; table?: string; vue?: string }> }) {
  await connection();
  const now = new Date();
  const [{ agents, debates, engine, record }, { debateId: dailyId, held }, analyzable, params, capital, review] = await Promise.all([getAiRoom(), dailyInfo(now), getAnalyzableMatches(), searchParams, currentCapital(), getDayReview(now).catch(() => null)]);
  const running = debates.find((d) => d.status === "RUNNING");
  const runningTable = running ? tableProgress(running) : null;
  const launchBlocked = !engine.ready
    ? engine.mode === "CLAUDE" ? "Ajoutez la clé ANTHROPIC_API_KEY pour lancer une analyse." : engine.mode === "GROQ" ? "Ajoutez la clé GROQ_API_KEY pour lancer une analyse." : "Connectez Ollama et installez le modèle pour lancer une analyse."
    : running ? (running.id === dailyId ? "La table prépare le billet du jour : réessaie dans quelques minutes." : "Une analyse est en cours : patientez jusqu'à son billet.") : null;
  const chatAgents = agents.map((a) => ({ id: a.id, name: a.name, accent: a.accent }));
  const dailyAny = dailyId ? debates.find((d) => d.id === dailyId) : undefined;
  // seul un billet de la table (v3) compte : une analyse de l'ancienne version part dans l'historique
  const daily = dailyAny?.status === "CLOSED" && reportOf(dailyAny)?.v === 3 ? dailyAny : undefined;
  const dailyFailed = dailyAny && (dailyAny.status === "ERROR" || dailyAny.status === "CANCELLED") ? dailyAny : undefined;
  const dailyReport = daily ? reportOf(daily) : null;
  const dayStart = parisDayBounds(now, 0).start;
  // analyses d'un match demandées aujourd'hui
  const matchAnalyses = debates.filter((d) => d.mode === ANALYST_MODE && d.status === "CLOSED" && d.matchLinks.length === 1 && d.id !== dailyId && d.versions.length === 0 && d.createdAt >= dayStart && d.state?.includes('"match"') && reportOf(d)?.v === 3);
  // pronostics du jour (billet + analyses d'un match), pour les conseils sur mes paris
  const tableMatches = [held ? null : dailyReport, ...matchAnalyses.map(reportOf)].flatMap((r) => (r?.v === 3 ? r.matches : []));
  const pool = poolOf(tableMatches);
  // le billet du jour préparé le matin reste caché jusqu'à midi ; sa préparation avance en silence
  const dailyHidden = held && (!running || running.id === dailyId);
  const runningDaily = running && running.id === dailyId;

  // une fenêtre par analyse de la table, toujours au même endroit : quand l'analyse se termine, la fenêtre ouverte
  // reste ouverte, jusqu'à ce que l'utilisateur la ferme
  const windows: { id: string; running: boolean; initial: TableMatch[]; total: number; title: string; autoOpen: boolean }[] = [];
  if (running && runningTable)
    windows.push({
      id: running.id,
      running: true,
      initial: runningTable,
      total: running.matchLinks.length,
      title: runningDaily ? "La table du jour" : (matchNames(running)[0] ?? "La table"),
      autoOpen: !(held && runningDaily),
    });
  if (daily && dailyReport?.v === 3 && !held)
    windows.push({ id: daily.id, running: false, initial: dailyReport.matches, total: dailyReport.matches.length, title: "La table du jour", autoOpen: params.table === "1" });
  for (const d of matchAnalyses) {
    const r = reportOf(d);
    if (r?.v === 3) windows.push({ id: d.id, running: false, initial: r.matches, total: r.matches.length, title: matchNames(d)[0] ?? "La table", autoOpen: false });
  }
  const dayAgo = new Date(now.getTime() - 86400_000);
  const key = (d: Debate) => matchNames(d).slice().sort().join("|");
  const seen = new Set<string>(daily ? [key(daily)] : []);
  const history: Debate[] = [];
  for (const d of debates) {
    if (d === daily || d === dailyFailed || d.status === "RUNNING" || matchAnalyses.includes(d)) continue;
    if (d.status !== "CLOSED" && d.createdAt <= dayAgo) continue;
    if (seen.has(key(d)) && !(d.mode === ANALYST_MODE && d.versions.length)) continue;
    seen.add(key(d));
    history.push(d);
  }

  if (params.vue === "historique")
    return (
      <div className="space-y-4">
        <Link href="/lab" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent">
          <ChevronDown className="size-4 rotate-90" aria-hidden /> Retour au Lab
        </Link>
        <h2 className="text-lg font-semibold">Historique et stats</h2>
        <div className="rounded-2xl border border-line bg-surface">
          <div className="space-y-6 p-4">
          <LabScoreCard score={record.score} />
          <LabRecord record={record} agents={chatAgents} />
          <Suspense fallback={null}>
            <ScanSection recordOnly />
          </Suspense>
          {history.length > 0 && (
            <section>
              <h3 className="mb-2 text-sm font-semibold">Analyses précédentes</h3>
              <ul className="space-y-2">
                {history.map((d) => {
                  const v = verdictOf(d);
                  return (
                    <li key={d.id}>
                      <details className="group/h rounded-2xl border border-line">
                        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 py-2">
                          <span className="size-2 shrink-0 rounded-full" style={{ background: v.tone }} aria-hidden />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">
                              {matchNames(d).slice(0, 2).join(", ")}
                              {matchNames(d).length > 2 ? ` +${matchNames(d).length - 2}` : ""}
                            </span>
                            <span className="block text-xs text-ink-3">
                              {matchDays(d)} · {v.label}
                            </span>
                          </span>
                          <ChevronDown className="size-4 shrink-0 text-ink-3 transition-transform group-open/h:rotate-180" aria-hidden />
                        </summary>
                        <div className="border-t border-line p-3 sm:p-4">
                          <DebateBody d={d} agents={chatAgents} now={now} />
                        </div>
                      </details>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <section>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <Sparkles className="size-4 text-accent" aria-hidden /> Relancer le billet
            </h3>
            <DailyLauncher disabledReason={launchBlocked} />
          </section>
        </div>
        </div>
      </div>
    );

  return (
    <div className="space-y-8">
      {!engine.ready && (
        <p className="flex items-start gap-2 rounded-2xl border border-warn/30 bg-warn/[0.06] px-4 py-3 text-sm text-warn">
          <WifiOff className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {engine.mode === "GROQ" || engine.mode === "CLAUDE" ? "IA en ligne non configurée" : engine.connected ? "Ollama connecté, modèle manquant" : "IA locale non connectée"} : {engine.detail}
          </span>
        </p>
      )}
      {engine.ready && !running && <AutoDaily />}
      {windows.map((w) => (
        <TableWindow key={w.id} debateId={w.id} running={w.running} initial={w.initial} total={w.total} agents={chatAgents} title={w.title} autoOpen={w.autoOpen} />
      ))}

      {running && runningTable && !(held && runningDaily) && (
        <section aria-label="Analyse en cours" className="rounded-3xl border border-line bg-surface px-5 py-6 text-center">
          <TableThinking agents={chatAgents} />
          <p className="mt-4 text-lg font-semibold">Les consultants sont à table</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-ink-2">
            {runningTable.length} match{runningTable.length > 1 ? "s" : ""} étudié{runningTable.length > 1 ? "s" : ""} sur {running.matchLinks.length}. Le billet s&apos;affiche ici à la fin.
          </p>
          <div className="mt-4">
            <OpenTableButton debateId={running.id} label="Suivre la discussion" />
          </div>
        </section>
      )}
      {running && !runningTable && (
        <section aria-label="Analyse en cours">
          <p className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <Radio className="size-4 text-neg" aria-hidden /> Analyse en cours · {matchDays(running)}
          </p>
          {running.mode === ANALYST_MODE ? (
            <AnalystRunner debateId={running.id} matches={running.matchLinks.length} agents={chatAgents} />
          ) : (
            <LiveDebate
              debateId={running.id}
              drive={isServerless()}
              agents={chatAgents}
              table
              initial={{
                status: running.status,
                thinkingAgentId: running.thinkingAgentId,
                error: running.error,
                verdict: running.verdict,
                messages: running.messages.map((m) => ({ id: m.id, agentId: m.agentId, stance: m.stance, content: m.content })),
              }}
            />
          )}
        </section>
      )}

      {review?.complete && <DayReviewCard review={review} />}

      <section aria-labelledby="billet-titre">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 id="billet-titre" className="text-lg font-semibold">Billet d&apos;analyse du jour</h2>
            {daily && <p className="text-xs text-ink-3">{matchDays(daily)} · {dailyReport?.v === 3 ? `${dailyReport.matches.length} matchs passés à la table` : "ancienne analyse"}</p>}
          </div>
        </div>
        {dailyHidden ? (
          <div className="rounded-3xl border border-line bg-surface/80 px-5 py-6 text-center backdrop-blur-sm">
            <TableThinking agents={chatAgents} />
            <p className="mt-4 text-lg font-semibold">Disponible à 12h</p>
            <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-ink-2">
              {runningDaily && runningTable
                ? `La table prépare le billet : ${runningTable.length} match${runningTable.length > 1 ? "s" : ""} étudié${runningTable.length > 1 ? "s" : ""} sur ${running.matchLinks.length}. Tous les matchs du jour y passent.`
                : daily
                  ? "Le billet est prêt : tous les matchs du jour sont passés à la table. Il se dévoile à midi."
                  : "Chaque matin à partir de 10h30, la table étudie tous les matchs du jour. Le billet se dévoile à midi, une notification te prévient."}
            </p>
          </div>
        ) : daily && dailyReport?.v === 3 ? (
          <>
            <ImpactAlerts debateId={daily.id} closed={daily.versions.length === 0} impacts={daily.impactsFrom} />
            <DayBillet debateId={daily.id} matches={dailyReport.matches} now={now.toISOString()} />
          </>
        ) : daily ? (
          <DebateBody d={daily} agents={chatAgents} featured />
        ) : runningDaily ? (
          <p className="rounded-2xl border border-line px-4 py-5 text-center text-sm text-ink-3">Il arrive : la table est en train de l&apos;écrire.</p>
        ) : (
          <div className="rounded-3xl border border-line bg-surface px-5 py-6 text-center">
            <TableThinking agents={chatAgents} />
            <p className="mt-4 text-base font-semibold">{dailyFailed ? "Le billet du jour n'a pas abouti" : "Le billet du jour se prépare"}</p>
            <p className="mx-auto mt-1 max-w-md text-sm leading-relaxed text-ink-2">
              {dailyFailed
                ? `${dailyFailed.error ?? "Erreur inconnue."} Nouvel essai automatique dans 20 minutes, ou relancez-le en bas de page.`
                : "Il se lance tout seul : chaque match à venir passe devant les consultants."}
            </p>
          </div>
        )}
      </section>

      <section aria-labelledby="paris-titre">
        <h2 id="paris-titre" className="mb-3 scroll-mt-20 text-lg font-semibold">Mes paris</h2>
        <SlipBoard pool={pool} capital={capital} />
      </section>

      <details id="analyser" open={!!params.match || matchAnalyses.length > 0} className="group scroll-mt-20 rounded-2xl border border-line bg-surface">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4">
          <Search className="size-4 text-ink-2" aria-hidden />
          <span className="text-base font-semibold">Analyser un match</span>
          <ChevronDown className="ml-auto size-4 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="space-y-4 border-t border-line p-4">
          <MatchAnalysisForm matches={analyzable} initialMatch={params.match ?? null} disabledReason={launchBlocked} />
          {matchAnalyses.map((d) => (
            <div key={d.id} className="border-t border-line pt-4">
              <DebateBody d={d} agents={chatAgents} featured now={now} withWindow={false} />
            </div>
          ))}
        </div>
      </details>

      <Link href="/lab?vue=historique" className="flex min-h-14 items-center gap-3 rounded-2xl border border-line bg-surface px-4 text-sm font-semibold">
        <History className="size-4 text-ink-2" aria-hidden />
        <span className="flex-1">Historique et stats du Lab</span>
        <ChevronDown className="size-4 -rotate-90 text-ink-3" aria-hidden />
      </Link>
    </div>
  );
}

const reportOf = (d: Debate) => (d.mode === ANALYST_MODE ? (d.messages.map((m) => readReport(m.content)).find(Boolean) ?? null) : null);

/** Une analyse terminée : rapport de l'analyste, ou ancienne discussion des spécialistes. */
function DebateBody({ d, agents, featured = false, now = new Date(), withWindow = true }: { d: Debate; agents: Agents; featured?: boolean; now?: Date; withWindow?: boolean }) {
  const report = d.mode === ANALYST_MODE ? d.messages.map((m) => readReport(m.content)).find(Boolean) : null;
  if (report?.v === 3)
    return (
      <div className="space-y-2">
        {report.idea && (
          <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface-2/50 px-3 py-2">
            <p className="min-w-0 flex-1 text-sm">
              <span className="text-ink-3">Ton idée · </span>
              <span className="font-semibold">{report.idea.label}</span>
              {report.idea.bet && <span className="data"> · {formatOdds(report.idea.bet.odds)}</span>}
              <span className="block text-xs text-ink-3">
                {report.matches[0]?.pick && report.idea.bet && report.matches[0].pick.ref === report.idea.bet.ref ? "La table est d'accord avec toi." : report.idea.bet ? "La table propose autre chose, à toi de voir." : "Pas de cote disponible pour cette idée."}
              </span>
            </p>
            {report.idea.bet && report.matches[0] && report.matches[0].pick?.ref !== report.idea.bet.ref && (
              <AddPick leg={{ matchId: report.matches[0].matchId, matchLabel: report.matches[0].label, competition: report.matches[0].competition, market: report.idea.bet.market, selection: report.idea.bet.selection, odds: report.idea.bet.odds }} />
            )}
          </div>
        )}
        {withWindow && <TableWindow debateId={d.id} running={false} initial={report.matches} total={report.matches.length} agents={agents} title={matchNames(d).length === 1 ? matchNames(d)[0]! : "La table"} />}
        <DayBillet debateId={d.id} matches={report.matches} now={now.toISOString()} />
      </div>
    );
  if (report?.v === 2)
    return (
      <div className="space-y-2">
        {d.versions.length > 0 && (
          <p className="rounded-lg border border-line bg-surface-2/60 px-3 py-1.5 text-[11px] text-ink-3">
            Remplacée par une nouvelle analyse{d.versions[0]!.changeNote ? ` · ${d.versions[0]!.changeNote}` : ""}.
          </p>
        )}
        <AnalystChat report={report} suggestions={d.suggestions} agents={agents} replaces={d.parent ? { at: d.parent.createdAt, reason: d.changeNote } : null} />
      </div>
    );
  if (report) return <AnalystView report={report} suggestions={d.suggestions} agents={agents} verdict={verdictOf(d)} />;
  if (d.mode === ANALYST_MODE)
    return (
      <div className="flex items-start gap-2 rounded-2xl border border-warn/30 bg-warn/[0.06] px-4 py-3 text-xs text-warn">
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
        <span>{d.error ?? "Analyse interrompue."} Aucun billet n&apos;a été proposé.</span>
      </div>
    );
  return featured ? <AnalysisCard d={d} agents={agents} openChat /> : <AnalysisCard d={d} agents={agents} bare />;
}

function MatchList({ d }: { d: Debate }) {
  const links = d.matchLinks.length ? d.matchLinks.map((l) => l.match) : d.match ? [d.match] : [];
  if (!links.length) return null;
  return (
    <details className="mb-4 rounded-xl border border-line bg-surface-2/40 px-3 py-2 text-xs">
      <summary className="cursor-pointer list-none text-ink-2">
        {links.length} match{links.length > 1 ? "s" : ""} analysé{links.length > 1 ? "s" : ""} · {matchDays(d)} ›
      </summary>
      <ul className="mt-2 space-y-1">
        {links.map((m) => (
          <li key={m.id} className="flex items-baseline gap-2">
            <Link href={`/matches/${m.id}`} className="min-w-0 truncate font-medium hover:underline">
              {m.homeTeam.name} – {m.awayTeam.name}
            </Link>
            <span className="ml-auto shrink-0 text-ink-3">
              {m.competition.name} · {formatDateTime(m.kickoff)}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Un pronostic : verdict en une phrase, la discussion des consultants (fiches puis réactions), puis le billet. */
function AnalysisCard({ d, agents, openChat = false, bare = false }: { d: Debate; agents: Agents; openChat?: boolean; bare?: boolean }) {
  const v = verdictOf(d);
  const tickets = d.suggestions.filter((x) => x.risk && x.risk !== "CARTE" && x.risk !== "PRONO");
  const combos = tickets.filter((x) => x.legs.length > 1);
  // simples : les tickets à un seul pari puis la carte, sans doublon
  const legKey = (x: Debate["suggestions"][number]) => x.legs.map((l) => `${l.matchLabel}|${l.market}|${l.selection}`).join("+");
  const singleKeys = new Set<string>();
  const singles = [...tickets.filter((x) => x.legs.length === 1), ...d.suggestions.filter((x) => x.risk === "CARTE")].filter((x) => {
    const k = legKey(x);
    if (singleKeys.has(k)) return false;
    singleKeys.add(k);
    return true;
  });
  const legacy = d.suggestions.filter((x) => !x.risk && x.status !== "REJECTED" && x.status !== "DRAFT");
  const messages = d.messages.map((m) => ({ id: m.id, agentId: m.agentId, stance: m.stance, content: m.content }));
  const fiches = messages.filter((m) => m.content.startsWith("[[scan]]")).length;
  return (
    <article className="space-y-3">
      <div className={cn(!bare && "rounded-2xl border border-line bg-surface p-4 sm:p-5")}>
        <MatchList d={d} />
        <div className="flex items-start gap-2">
          <span className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: v.tone }} />
          <div className="min-w-0">
            <p className="text-sm font-semibold">{v.label}</p>
            {d.summary && <p className="mt-0.5 text-sm leading-snug text-ink-2">{tidy(d.summary)}</p>}
          </div>
        </div>
      </div>

      <DebateVersion
        parent={d.parent ? { createdAt: d.parent.createdAt, verdictLabel: d.parent.verdict ? VERDICT[d.parent.verdict]?.label ?? d.parent.verdict : null } : null}
        changeNote={d.changeNote}
        newerVersions={d.versions.length}
      />
      <ImpactAlerts debateId={d.id} closed={d.status === "CLOSED" && d.versions.length === 0} impacts={d.impactsFrom} />

      {(d.status === "ERROR" || d.status === "CANCELLED") && (
        <div className={cn("flex items-start gap-2 rounded-2xl border px-4 py-3 text-xs", d.status === "ERROR" ? "border-warn/30 bg-warn/[0.06] text-warn" : "border-line bg-surface text-ink-2")}>
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span>{d.error ?? (d.status === "CANCELLED" ? "Analyse arrêtée." : "Erreur pendant l'analyse.")} Aucun ticket n&apos;a été proposé.</span>
        </div>
      )}

      {messages.length > 0 && (
        <details open={openChat} className="group rounded-2xl border border-line bg-surface">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium">
            <MessagesSquare className="size-4 text-ink-3" />
            La discussion des consultants
            <span className="text-[11px] font-normal text-ink-3">{fiches ? `${fiches} fiche${fiches > 1 ? "s" : ""} · ` : ""}{messages.length - fiches} messages</span>
            <ChevronDown className="ml-auto size-4 text-ink-3 transition-transform group-open:rotate-180" />
          </summary>
          <div className="border-t border-line px-3 py-4 sm:px-5">
            <DebateChat agents={agents} messages={messages} table={openChat} />
          </div>
        </details>
      )}

      {(singles.length > 0 || combos.length > 0) && (
        <section className="space-y-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Ticket className="size-4 text-accent" /> Le billet
            <span className="text-[11px] font-normal text-ink-3">tiré de la discussion · rien n&apos;est joué sans vous</span>
          </h3>
          {singles.length > 0 && <TicketOptions suggestions={singles} agents={agents} title={`Simples (${singles.length})`} hint="un pari par match" />}
          {combos.length > 0 && <TicketOptions suggestions={combos} agents={agents} title={`Combinés (${combos.length})`} hint="du plus sûr au plus osé" />}
        </section>
      )}
      {legacy.length > 0 && <LegacySuggestions suggestions={legacy} />}

      <DebateNews used={d.newsUsed} />
    </article>
  );
}

/** Anciennes suggestions (avant les 3 tickets) : conservées telles quelles. */
function LegacySuggestions({ suggestions }: { suggestions: Debate["suggestions"] }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-4 py-4 sm:px-5">
      <p className="mb-2 text-xs text-ink-3">Suggestions — jamais enregistrées sans votre validation</p>
      <ul className="space-y-2">
        {suggestions.map((s) => (
          <li key={s.id} className="rounded-xl border border-line-strong bg-surface-2/40 p-3">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                {s.kind === "COMBO" ? (
                  <Badge tone="accent">
                    <Layers className="mr-1 inline size-3" />
                    Combiné ×{s.legs.length}
                  </Badge>
                ) : (
                  <Badge>Simple</Badge>
                )}
                <ul className="mt-2 space-y-1">
                  {s.legs.map((l) => (
                    <li key={l.id} className="text-sm">
                      <span className="font-medium">{legPick(l.matchLabel, l.market, l.selection)}</span>
                      <span className="text-xs text-ink-3"> · {l.matchLabel} · {formatOdds(l.odds)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-ink-3">{tidy(s.rationale)}</p>
              </div>
              <p className="data shrink-0 text-base font-semibold">{formatOdds(s.odds)}</p>
            </div>
            <div className="mt-3 flex justify-end border-t border-line pt-3">
              {s.bet ? (
                <Badge tone="pos">Validée</Badge>
              ) : (
                <ToSlipButton legs={s.legs.map((l) => ({ matchId: l.matchId, matchLabel: l.matchLabel, competition: l.competition, market: l.market, selection: l.selection, odds: l.odds }))} />
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
