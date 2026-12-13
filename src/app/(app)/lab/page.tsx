import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { AlertTriangle, Layers, MessagesSquare, Plus, Sparkles, Wifi, WifiOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { FadeIn } from "@/components/ui/fade-in";
import { AgentAvatar } from "@/features/ai-room/agent-avatar";
import { DebateRoom } from "@/features/ai-room/debate-room";
import { DebateTabs } from "@/features/ai-room/debate-tabs";
import { legPick } from "@/features/bankroll/combo";
import { formatDateTime, formatOdds, formatPct } from "@/lib/format";
import { cn } from "@/lib/cn";
import { getAiRoom, getDebatableMatches } from "@/server/services/ai-room";
import { DebateNews, DebateVersion, ImpactAlerts } from "@/features/news/debate-news";
import { LiveDebate } from "@/features/ai-room/live-debate";
import { isServerless } from "@/server/runtime";
import { NewDebateForm } from "@/features/ai-room/new-debate-form";
import { DailyLauncher } from "@/features/ai-room/daily-launcher";
import { TicketOptions } from "@/features/ai-room/ticket-options";
import { formatDay, formatTime } from "@/lib/format";

export const metadata = { title: "Lab" };

const VERDICT: Record<string, { label: string; className: string; tone: string }> = {
  NO_OPPORTUNITY: { label: "Aucune opportunité fiable", className: "border-line-strong bg-surface-3 text-ink", tone: "#a4a7ae" },
  OPPORTUNITY: { label: "Pari avec valeur identifié", className: "border-pos/40 bg-pos/10 text-pos", tone: "#3DD68C" },
  OPTIONS: { label: "Options de pari proposées", className: "border-accent/40 bg-accent/10 text-ink", tone: "#C5F368" },
  INCONCLUSIVE: { label: "Non concluant", className: "border-warn/40 bg-warn/10 text-warn", tone: "#e0a72e" },
  SUSPENDED: { label: "Analyse suspendue · information attendue", className: "border-warn/40 bg-warn/10 text-warn", tone: "#e8b13a" },
};
const SUGGESTION_STATUS: Record<string, string> = { DRAFT: "Sur la table · débat en cours", PROPOSED: "Retenue par le Chairman", ACCEPTED: "Validée", REJECTED: "Écartée pendant le débat" };
const DEBATE_STATUS: Record<string, { label: string; tone: string }> = {
  RUNNING: { label: "en cours", tone: "#ef6b6c" },
  CANCELLED: { label: "arrêté", tone: "#6c7079" },
  ERROR: { label: "erreur", tone: "#e0a72e" },
};

export default function AiRoomPage() {
  return (
    <div className="relative">
      {/* Ambiance propre au Lab */}
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-x-4 -top-5 h-80 sm:-inset-x-6 lg:-inset-x-10 lg:-top-10"
        style={{ background: "radial-gradient(60% 100% at 50% 0%, rgba(197,243,104,0.09), transparent 70%)" }}
      />
      <div className="relative">
        <div className="mb-6">
          <p className="mb-1 text-xs font-medium uppercase tracking-[0.14em] text-accent/80">Stryke Lab · multi-agents</p>
          <h1 className="text-[26px] font-semibold tracking-tight sm:text-3xl">Lab</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-ink-2">
            Les agents étudient les matchs et sortent 3 paris : prudent, équilibré, audacieux.
          </p>
        </div>
        <Suspense
          fallback={
            <div className="space-y-4">
              <Skeleton className="h-20" />
              <Skeleton className="h-40" />
              <Skeleton className="h-96" />
            </div>
          }
        >
          <AiRoomContent />
        </Suspense>
      </div>
    </div>
  );
}

async function AiRoomContent() {
  await connection();
  const [{ agents, debates, engine }, debatable] = await Promise.all([getAiRoom(), getDebatableMatches()]);
  const running = debates.some((d) => d.status === "RUNNING");
  const launchBlocked = !engine.ready
    ? engine.mode === "GROQ" ? "Ajoutez la clé GROQ_API_KEY pour lancer une analyse." : "Connectez Ollama et installez le modèle pour lancer une analyse."
    : running ? "Une analyse est déjà en cours : elle s'affiche ci-dessous." : null;
  const byId = new Map(agents.map((a) => [a.id, a]));

  return (
    <div className="space-y-5">
      {/* Statut du moteur */}
      <FadeIn>
        {engine.ready ? (
          <p className="flex items-center gap-2 text-xs text-ink-3">
            <Wifi className="size-3.5 text-pos" /> IA connectée · cotes réelles contrôlées
          </p>
        ) : (
          <div className="flex items-start gap-3 rounded-2xl border border-warn/30 bg-warn/[0.06] p-4">
            <WifiOff className="mt-0.5 size-4 shrink-0 text-warn" />
            <div className="min-w-0 text-sm">
              <p className="font-medium">{engine.mode === "GROQ" ? "IA en ligne non configurée" : engine.connected ? "Ollama connecté · modèle manquant" : "IA locale non connectée"}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-ink-2">{engine.detail}</p>
            </div>
          </div>
        )}
      </FadeIn>

      {/* Nouveau débat */}
      <FadeIn>
        <section className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2">
            <Sparkles className="size-4 text-accent" />
            <h2 className="text-sm font-medium">Analyse du jour</h2>
          </div>
          <p className="mb-3 text-xs leading-relaxed text-ink-3">
            Un clic : les agents passent en revue les prochains matchs cotés et proposent 3 paris. Rien n&apos;est joué sans vous.
          </p>
          <DailyLauncher disabledReason={launchBlocked} />
          <details className="group mt-4 border-t border-line pt-3">
            <summary className="cursor-pointer list-none text-xs text-ink-2 hover:text-ink">Ou choisir les matchs moi-même ›</summary>
            <div className="mt-3">
          <NewDebateForm
            matches={debatable.map((m) => ({
              id: m.id,
              label: `${m.homeTeam.name} – ${m.awayTeam.name}`,
              competition: m.competition.name,
              kickoffLabel: formatTime(m.kickoff),
              dayLabel: formatDay(m.kickoff),
              quotes: m._count.odds,
            }))}
            disabledReason={launchBlocked}
          />
            </div>
          </details>
        </section>
      </FadeIn>

      {/* Débats */}
      <section>
        <h2 className="mb-3 text-sm font-medium text-ink-2">La salle</h2>
        {debates.length === 0 ? (
          <EmptyState icon={<MessagesSquare className="size-4" />} title="Aucun débat">
            Lancez un premier débat ci-dessus : la salle s&apos;anime en direct.
          </EmptyState>
        ) : (
          <DebateTabs
            tabs={debates.map((d) => {
              const rounds = d.messages.reduce((m, x) => Math.max(m, x.round), 0);
              return {
                id: d.id,
                label: d.title,
                hint: DEBATE_STATUS[d.status]
                  ? `${rounds ? `${rounds} tour${rounds > 1 ? "s" : ""} · ` : ""}${DEBATE_STATUS[d.status].label}`
                  : `${rounds} tour${rounds > 1 ? "s" : ""} · ${d.verdict ? VERDICT[d.verdict]?.label ?? d.verdict : "—"}`,
                tone: DEBATE_STATUS[d.status]?.tone ?? (d.verdict ? VERDICT[d.verdict]?.tone ?? "#a4a7ae" : "#C5F368"),
              };
            })}
          >
          {debates.map((d) => (
            <FadeIn key={d.id}>
              <article className="space-y-3">
                <DebateVersion
                  parent={d.parent ? { createdAt: d.parent.createdAt, verdictLabel: d.parent.verdict ? VERDICT[d.parent.verdict]?.label ?? d.parent.verdict : null } : null}
                  changeNote={d.changeNote}
                  newerVersions={d.versions.length}
                />
                <ImpactAlerts debateId={d.id} closed={d.status === "CLOSED" && d.versions.length === 0} impacts={d.impactsFrom} />

                {(() => {
                  const room = {
                    title: d.title,
                    subtitle: d.matchLinks.length
                      ? [...new Set(d.matchLinks.map((l) => l.match.competition.name))].join(" · ") + ` · ${formatDateTime(d.matchLinks[0].match.kickoff)}`
                      : `${d.match?.competition.name ?? ""}${d.match ? ` · ${formatDateTime(d.match.kickoff)}` : ""}`,
                    isStaticDemo: d.mode === "DEMO_STATIC",
                    engineLabel: d.mode === "OLLAMA" ? `IA locale · ${d.model ?? "Ollama"}` : d.mode === "GROQ" ? `Groq · ${d.model ?? ""}` : undefined,
                    agents: agents.map((a) => ({ id: a.id, name: a.name, accent: a.accent })),
                    verdict: d.verdict,
                    verdictLabel: d.verdict ? VERDICT[d.verdict]?.label ?? d.verdict : null,
                  };
                  const messages = d.messages.map((m) => ({
                    id: m.id,
                    agentId: m.agentId,
                    round: m.round,
                    stance: m.stance,
                    content: m.content,
                    replyToAgentId: m.replyTo?.agentId ?? null,
                    suggestionId: m.suggestionId,
                  }));
                  const proposals = d.suggestions.map((s) => ({
                    id: s.id,
                    kind: s.kind,
                    status: s.status,
                    odds: s.odds,
                    legs: s.legs.map((l) => ({ matchLabel: l.matchLabel, market: l.market, selection: l.selection, odds: l.odds })),
                  }));
                  return d.status === "RUNNING" ? (
                    <LiveDebate
                      {...room}
                      debateId={d.id}
                      drive={isServerless()}
                      initial={{ status: d.status, thinkingAgentId: d.thinkingAgentId, error: d.error, verdict: d.verdict, messages, proposals }}
                    />
                  ) : (
                    <DebateRoom {...room} messages={messages} proposals={proposals} />
                  );
                })()}

                {(d.status === "ERROR" || d.status === "CANCELLED") && (
                  <div className={cn("flex items-start gap-2 rounded-2xl border px-4 py-3 text-xs", d.status === "ERROR" ? "border-warn/30 bg-warn/[0.06] text-warn" : "border-line bg-surface text-ink-2")}>
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    <span>{d.error ?? (d.status === "CANCELLED" ? "Débat arrêté." : "Erreur pendant le débat.")} Aucune suggestion n&apos;a été retenue.</span>
                  </div>
                )}

                {d.verdict && (
                  <div className="rounded-2xl border border-line bg-surface px-4 py-4 sm:px-5">
                    <p className="mb-2 text-xs text-ink-3">Résumé du débat</p>
                    <div className={cn("rounded-xl border px-3 py-2.5 text-sm font-medium", VERDICT[d.verdict]?.className)}>
                      {VERDICT[d.verdict]?.label ?? d.verdict}
                    </div>
                    {d.summary && <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-ink-2">{d.summary}</p>}
                  </div>
                )}

                <DebateNews used={d.newsUsed} />

                {d.suggestions.some((x) => x.risk) && <TicketOptions suggestions={d.suggestions.filter((x) => x.risk)} studied={d.suggestions.filter((x) => !x.risk).length} />}

                {d.suggestions.some((x) => x.status !== "REJECTED" && x.status !== "DRAFT") && !d.suggestions.some((x) => x.risk) && (
                  <div className="rounded-2xl border border-line bg-surface px-4 py-4 sm:px-5">
                    <p className="mb-2 text-xs text-ink-3">Suggestions — jamais enregistrées sans votre validation</p>
                    <ul className="space-y-2">
                      {d.suggestions.filter((x) => x.status !== "REJECTED" && x.status !== "DRAFT").map((s) => {
                        const agent = byId.get(s.agentId)!;
                        const rejected = s.status === "REJECTED";
                        const draft = s.status === "DRAFT";
                        return (
                          <li key={s.id} className={cn("rounded-xl border p-3", rejected ? "border-line bg-surface opacity-70" : "border-line-strong bg-surface-2/40")}>
                            <div className="flex items-start gap-3">
                              <AgentAvatar id={agent.id} accent={agent.accent} size="sm" />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {s.kind === "COMBO" ? (
                                    <Badge tone="accent">
                                      <Layers className="mr-1 inline size-3" />
                                      Combiné ×{s.legs.length}
                                    </Badge>
                                  ) : (
                                    <Badge>Simple</Badge>
                                  )}
                                  <span className="text-[11px] text-ink-3">{SUGGESTION_STATUS[s.status] ?? s.status}</span>
                                  {s.confidence != null && <span className="tabular text-[11px] text-ink-3">· confiance {Math.round(s.confidence * 100)} %</span>}
                                </div>
                                <ul className="mt-2 space-y-1">
                                  {s.legs.map((l) => (
                                    <li key={l.id} className={cn("flex items-baseline gap-2 text-sm", rejected && "line-through decoration-ink-3")}>
                                      <span className="min-w-0 truncate">
                                        <span className="font-medium">{legPick(l.matchLabel, l.market, l.selection)}</span>
                                        <span className="text-xs text-ink-3"> · {l.matchLabel}</span>
                                      </span>
                                      <span className="tabular ml-auto shrink-0 text-right text-xs text-ink-2">
                                        {formatOdds(l.odds)}
                                        {l.bookmaker && <span className="block text-[10px] text-ink-3">{l.bookmaker}</span>}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                                <p className="mt-2 text-xs text-ink-3">{s.rationale}</p>
                              </div>
                              <div className="shrink-0 text-right">
                                <p className="text-[10px] text-ink-3">Cote</p>
                                <p className="data text-base font-semibold">{formatOdds(s.odds)}</p>
                              </div>
                            </div>
                            {!rejected && !draft && (
                              <div className="mt-3 flex justify-end border-t border-line pt-3">
                                {s.bet ? (
                                  <Badge tone="pos">Validée</Badge>
                                ) : (
                                  <Link
                                    href={`/bankroll?suggestion=${s.id}#nouveau-pari`}
                                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-medium text-bg font-semibold transition-opacity hover:opacity-90"
                                  >
                                    <Plus className="size-3.5" /> Examiner et valider
                                  </Link>
                                )}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </article>
            </FadeIn>
          ))}
          </DebateTabs>
        )}
      </section>
      {/* Agents */}
      <section>
        <h2 className="mb-3 text-sm font-medium text-ink-2">Performances des agents</h2>
        <div className="no-scrollbar -mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-5">
          {agents.map((a, i) => (
            <FadeIn key={a.id} index={i} className="w-[72%] shrink-0 snap-start sm:w-auto">
              <div className="h-full rounded-2xl border border-line bg-surface/80 p-4 backdrop-blur">
                <div className="flex items-center gap-3">
                  <AgentAvatar id={a.id} accent={a.accent} size="lg" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold uppercase tracking-wide">{a.name}</p>
                    <p className="text-xs text-ink-3">{a.specialty}</p>
                  </div>
                </div>
                <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-line pt-3 text-center">
                  <div>
                    <dt className="text-[10px] text-ink-3">Interv.</dt>
                    <dd className="tabular text-sm font-medium">{a._count.messages}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-ink-3">Paris</dt>
                    <dd className="tabular text-sm font-medium">{a.perf?.bets ?? 0}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-ink-3">Yield</dt>
                    <dd
                      className={cn(
                        "tabular text-sm font-medium",
                        (a.perf?.yield ?? 0) > 0 ? "text-pos" : (a.perf?.yield ?? 0) < 0 ? "text-neg" : "",
                      )}
                    >
                      {formatPct(a.perf?.yield ?? null)}
                    </dd>
                  </div>
                </dl>
              </div>
            </FadeIn>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-ink-3">
          Performances calculées sur les paris fictifs attribués à chaque agent (dont paris DEMO).
        </p>
      </section>

    </div>
  );
}
