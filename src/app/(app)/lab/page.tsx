import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { AlertTriangle, ChevronDown, History, Layers, MessagesSquare, Plus, Radio, Sparkles, Trophy, WifiOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { FadeIn } from "@/components/ui/fade-in";
import { legPick } from "@/features/bankroll/combo";
import { formatDateTime, formatOdds } from "@/lib/format";
import { cn } from "@/lib/cn";
import { getAiRoom, getDebatableMatches } from "@/server/services/ai-room";
import { DebateNews, DebateVersion, ImpactAlerts } from "@/features/news/debate-news";
import { LiveDebate } from "@/features/ai-room/live-debate";
import { isServerless } from "@/server/runtime";
import { NewDebateForm } from "@/features/ai-room/new-debate-form";
import { DailyLauncher } from "@/features/ai-room/daily-launcher";
import { TicketOptions } from "@/features/ai-room/ticket-options";
import { LabRecord } from "@/features/ai-room/lab-record-card";
import { DebateChat } from "@/features/ai-room/debate-chat";
import { ScanSection } from "@/features/ai-room/scan-section";
import { tidy } from "@/features/ai-room/chat-text";
import { formatDay, formatTime } from "@/lib/format";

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
        <div className="mb-5">
                    <h1 className="text-[26px] font-semibold tracking-tight sm:text-3xl">Lab</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-ink-2">
            Un avis par match tiré des chiffres, puis la discussion des spécialistes et 3 tickets. Rien n&apos;est joué sans vous.
          </p>
        </div>
        <div className="mb-8">
          <Suspense fallback={<Skeleton className="h-72" />}>
            <ScanSection />
          </Suspense>
        </div>
        <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold tracking-tight">
          <MessagesSquare className="size-5 text-accent" /> Pronostic des spécialistes
        </h2>
        <p className="mb-4 text-xs text-ink-3">Quatre spécialistes discutent du scan, des cotes et de l&apos;actualité, puis l&apos;application en tire 3 tickets.</p>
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
  if (DEBATE_STATUS[d.status]) return { label: d.status === "RUNNING" ? "En cours" : DEBATE_STATUS[d.status].label, tone: DEBATE_STATUS[d.status].tone };
  return { label: d.verdict ? VERDICT[d.verdict]?.label ?? d.verdict : "—", tone: d.verdict ? VERDICT[d.verdict]?.tone ?? "#a4a7ae" : "#a4a7ae" };
}

async function AiRoomContent() {
  await connection();
  const [{ agents, debates, engine, record }, debatable] = await Promise.all([getAiRoom(), getDebatableMatches()]);
  const running = debates.find((d) => d.status === "RUNNING");
  const launchBlocked = !engine.ready
    ? engine.mode === "GROQ" ? "Ajoutez la clé GROQ_API_KEY pour lancer une analyse." : "Connectez Ollama et installez le modèle pour lancer une analyse."
    : running ? "Une analyse est en cours : elle s'affiche juste en dessous." : null;
  const chatAgents = agents.map((a) => ({ id: a.id, name: a.name, accent: a.accent }));
  // le dernier pronostic abouti en avant ; les analyses ratées anciennes ne sont pas montrées
  const done = debates.filter((d) => d.status === "CLOSED");
  const latest = done[0];
  const dayAgo = new Date(new Date().getTime() - 86400_000);
  // relances sur les mêmes matchs : seule la plus récente reste visible, les autres sont comptées
  const key = (d: Debate) => matchNames(d).slice().sort().join("|");
  const seen = new Map<string, number>([...(latest ? [[key(latest), 0] as const] : []), ...(running ? [[key(running), 0] as const] : [])]);
  const history: { d: Debate; again: number }[] = [];
  for (const d of debates) {
    if (d === latest || d === running) continue;
    if (d.status !== "CLOSED" && d.createdAt <= dayAgo) continue;
    const k = key(d);
    if (seen.has(k)) {
      seen.set(k, seen.get(k)! + 1);
      continue;
    }
    seen.set(k, 0);
    history.push({ d, again: 0 });
  }
  for (const h of history) h.again = seen.get(key(h.d)) ?? 0;
  const latestAgain = latest ? seen.get(key(latest)) ?? 0 : 0;

  return (
    <div className="space-y-6">
      {!engine.ready && (
        <div className="flex items-start gap-3 rounded-2xl border border-warn/30 bg-warn/[0.06] p-4">
          <WifiOff className="mt-0.5 size-4 shrink-0 text-warn" />
          <div className="min-w-0 text-sm">
            <p className="font-medium">{engine.mode === "GROQ" ? "IA en ligne non configurée" : engine.connected ? "Ollama connecté · modèle manquant" : "IA locale non connectée"}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-ink-2">{engine.detail}</p>
          </div>
        </div>
      )}

      {/* 1. Lancer */}
      <FadeIn>
        <section className="rounded-2xl border border-accent/25 bg-surface p-4 sm:p-5">
          <div className="mb-1 flex items-center gap-2">
            <Sparkles className="size-4 text-accent" />
            <h2 className="text-sm font-semibold">Nouveau pronostic</h2>
          </div>
          <p className="mb-3 text-xs leading-relaxed text-ink-3">Choisissez la période : les spécialistes discutent des matchs cotés et proposent 3 tickets, du plus sûr au plus osé.</p>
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

      {/* 2. En direct */}
      {running && (
        <section>
          <SectionTitle icon={<Radio className="size-4 text-neg" />} title="Discussion en cours" hint={matchDays(running)} />
          <div className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
            <MatchList d={running} />
            <LiveDebate
              debateId={running.id}
              drive={isServerless()}
              agents={chatAgents}
              initial={{
                status: running.status,
                thinkingAgentId: running.thinkingAgentId,
                error: running.error,
                verdict: running.verdict,
                messages: running.messages.map((m) => ({ id: m.id, agentId: m.agentId, stance: m.stance, content: m.content })),
              }}
            />
          </div>
        </section>
      )}

      {/* 3. Dernier pronostic */}
      {latest ? (
        <section>
          <SectionTitle icon={<Trophy className="size-4 text-accent" />} title="Dernier pronostic" hint={`lancé ${formatDateTime(latest.createdAt)}${latestAgain ? ` · ${latestAgain} version${latestAgain > 1 ? "s" : ""} antérieure${latestAgain > 1 ? "s" : ""} masquée${latestAgain > 1 ? "s" : ""}` : ""}`} />
          <AnalysisCard d={latest} agents={chatAgents} openChat />
        </section>
      ) : (
        !running && (
          <EmptyState icon={<MessagesSquare className="size-4" />} title="Aucun pronostic pour l'instant">
            Lancez-en un ci-dessus : la discussion s&apos;affiche en direct.
          </EmptyState>
        )
      )}

      {/* 4. Historique */}
      {history.length > 0 && (
        <section>
          <SectionTitle icon={<History className="size-4 text-ink-3" />} title="Analyses précédentes" />
          <ul className="space-y-2">
            {history.map(({ d, again }) => {
              const v = verdictOf(d);
              return (
                <li key={d.id}>
                  <details className="group rounded-2xl border border-line bg-surface">
                    <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3">
                      <span className="size-2 shrink-0 rounded-full" style={{ background: v.tone }} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{matchNames(d).slice(0, 2).join(", ")}{matchNames(d).length > 2 ? ` +${matchNames(d).length - 2}` : ""}</span>
                        <span className="block text-[11px] text-ink-3">
                          {matchDays(d)} · {v.label} · lancé {formatDateTime(d.createdAt)}
                          {again > 0 && ` · ${again} analyse${again > 1 ? "s" : ""} plus ancienne${again > 1 ? "s" : ""} masquée${again > 1 ? "s" : ""}`}
                        </span>
                      </span>
                      <ChevronDown className="size-4 shrink-0 text-ink-3 transition-transform group-open:rotate-180" />
                    </summary>
                    <div className="border-t border-line p-3 sm:p-4">
                      <AnalysisCard d={d} agents={chatAgents} bare />
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <LabRecord record={record} agents={chatAgents} />
    </div>
  );
}

function SectionTitle({ icon, title, hint }: { icon: React.ReactNode; title: string; hint?: string }) {
  return (
    <div className="mb-2.5 flex items-center gap-2">
      {icon}
      <h2 className="text-sm font-semibold">{title}</h2>
      {hint && <span className="ml-auto text-[11px] text-ink-3">{hint}</span>}
    </div>
  );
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

/** Un pronostic : verdict en une phrase, les 3 tickets, puis la discussion qui y a mené. */
function AnalysisCard({ d, agents, openChat = false, bare = false }: { d: Debate; agents: Agents; openChat?: boolean; bare?: boolean }) {
  const v = verdictOf(d);
  const tickets = d.suggestions.filter((x) => x.risk && x.risk !== "CARTE");
  const carte = d.suggestions.filter((x) => x.risk === "CARTE");
  const legacy = d.suggestions.filter((x) => !x.risk && x.status !== "REJECTED" && x.status !== "DRAFT");
  const messages = d.messages.map((m) => ({ id: m.id, agentId: m.agentId, stance: m.stance, content: m.content }));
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

      {tickets.length > 0 && <TicketOptions suggestions={tickets} agents={agents} />}
      {carte.length > 0 && <TicketOptions suggestions={carte} agents={agents} title="Paris à la carte" hint="soutenus par les spécialistes" />}
      {legacy.length > 0 && <LegacySuggestions suggestions={legacy} />}

      {messages.length > 0 && (
        <details open={openChat} className="group rounded-2xl border border-line bg-surface">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium">
            <MessagesSquare className="size-4 text-ink-3" />
            La discussion
            <span className="text-[11px] font-normal text-ink-3">{messages.length} messages</span>
            <ChevronDown className="ml-auto size-4 text-ink-3 transition-transform group-open:rotate-180" />
          </summary>
          <div className="border-t border-line px-3 py-4 sm:px-5">
            <DebateChat agents={agents} messages={messages} />
          </div>
        </details>
      )}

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
                <Link href={`/bankroll?suggestion=${s.id}#nouveau-pari`} className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-bg">
                  <Plus className="size-3.5" /> Examiner et valider
                </Link>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
