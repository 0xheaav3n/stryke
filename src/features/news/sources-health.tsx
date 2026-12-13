import { formatDateTime, formatRelative } from "@/lib/format";
import { cn } from "@/lib/cn";
import { FRESHNESS_LABEL, type Freshness } from "@/server/news/status";
import type { getSourcesHealth } from "@/server/services/news";
import { deleteSourceAction, toggleSourceAction } from "@/server/actions/news";
import { AddSourceForm, ReplaceUrlForm } from "./source-forms";

const DOT: Record<Freshness, string> = { LIVE: "bg-pos", LATE: "bg-warn", ERROR: "bg-neg", DISABLED: "bg-ink-3", NEVER: "bg-ink-3" };
const KIND: Record<string, string> = { RSS: "Flux RSS", YOUTUBE_RSS: "YouTube (flux public)", YOUTUBE_API: "YouTube Data API", X_API: "API X" };

export function SourcesHealth({ data, now }: { data: Awaited<ReturnType<typeof getSourcesHealth>>; now: Date }) {
  return (
    <div className="space-y-3">
      <p className="text-xs leading-relaxed text-ink-3">
        Ordonnanceur {data.scheduler.running ? "actif" : "arrêté"}
        {data.scheduler.lastTickAt ? ` · dernier passage ${formatRelative(data.scheduler.lastTickAt, now)}` : ""}. « En direct » signifie que la dernière collecte
        réussie date de moins de deux intervalles ; sinon le retard est affiché. Les paywalls et conditions d&apos;accès des fournisseurs sont respectés : seuls les
        titres, extraits et liens publiés dans les flux sont lus.
      </p>
      <AddSourceForm />
      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
        {data.sources.map((s) => (
          <li key={s.id} className="px-4 py-3">
            <div className="flex items-center gap-2">
              <span className={cn("size-2 shrink-0 rounded-full", DOT[s.freshness])} />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{s.name}</span>
              <span className={cn("shrink-0 text-[11px]", s.freshness === "LIVE" ? "text-pos" : s.freshness === "ERROR" ? "text-neg" : s.freshness === "LATE" ? "text-warn" : "text-ink-3")}>
                {s.userDisabled ? "Désactivée par vous" : s.status === "DISABLED" ? "Clé manquante" : FRESHNESS_LABEL[s.freshness]}
              </span>
            </div>
            <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5 pl-4 text-[11px] text-ink-3 sm:grid-cols-4">
              <div>{KIND[s.kind] ?? s.kind} · toutes les {s.intervalMinutes} min</div>
              <div>Dernière collecte réussie : {s.lastSuccessAt ? formatDateTime(s.lastSuccessAt) : "jamais"}</div>
              <div>Dernière publication connue : {s.lastItemAt ? formatDateTime(s.lastItemAt) : "—"}</div>
              <div>{s._count.articles} élément(s) en base</div>
            </dl>
            {s.lastError && s.freshness !== "LIVE" && <p className="mt-1 pl-4 text-[11px] text-neg">Erreur : {s.lastError}{s.consecutiveFailures > 1 ? ` (${s.consecutiveFailures} échecs de suite)` : ""}{s.nextAttemptAt ? ` · nouvel essai ${formatRelative(s.nextAttemptAt, now)}` : ""}</p>}
            {s.notes && <p className="mt-1 pl-4 text-[11px] text-ink-3">{s.notes}</p>}
            {s.tier === "OFFICIAL" && <p className="mt-1 pl-4 text-[11px] text-pos">Source officielle : ses informations sont classées niveau A.</p>}
            {!(s.status === "DISABLED" && !s.userDisabled) && (
              <div className="mt-2 flex flex-wrap items-center gap-2 pl-4">
                <form action={toggleSourceAction}>
                  <input type="hidden" name="sourceId" value={s.id} />
                  <button className="rounded-lg border border-line-strong px-2.5 py-1 text-[11px] text-ink-2 hover:text-ink">{s.userDisabled ? "Réactiver" : "Désactiver"}</button>
                </form>
                {s.custom && (
                  <form action={deleteSourceAction}>
                    <input type="hidden" name="sourceId" value={s.id} />
                    <button className="rounded-lg border border-neg/30 px-2.5 py-1 text-[11px] text-neg hover:bg-neg/10">Supprimer (avec ses {s._count.articles} élément(s))</button>
                  </form>
                )}
              </div>
            )}
            {(s.kind === "RSS" || s.kind === "YOUTUBE_RSS") && <ReplaceUrlForm sourceId={s.id} current={s.url} />}
          </li>
        ))}
      </ul>
    </div>
  );
}
