import { ExternalLink, GitBranch, Newspaper, RotateCcw, X } from "lucide-react";
import { formatDateTime } from "@/lib/format";
import { categoryLabel } from "@/server/news/categories";
import { dismissImpactAction, relaunchAnalysisAction } from "@/server/actions/news";
import { ConfirmationBadge } from "./confirmation-badge";

interface ArticleLite {
  title: string;
  canonicalUrl: string;
  publishedAt: Date | null;
  categoryId: string | null;
  confirmation: string;
  source: { name: string };
}

/** Lignée des versions : une relance ne remplace jamais l'analyse précédente. */
export function DebateVersion({ parent, changeNote, newerVersions }: { parent: { createdAt: Date; verdictLabel: string | null } | null; changeNote: string | null; newerVersions: number }) {
  if (!parent && !newerVersions) return null;
  return (
    <div className="flex items-start gap-2 rounded-2xl border border-line bg-surface px-4 py-3 text-xs text-ink-2">
      <GitBranch className="mt-0.5 size-3.5 shrink-0 text-accent" />
      <div className="min-w-0 space-y-1">
        {parent && (
          <p>
            Nouvelle version de l&apos;analyse du {formatDateTime(parent.createdAt)}
            {parent.verdictLabel ? ` (verdict alors : ${parent.verdictLabel})` : ""}, conservée dans l&apos;historique.
          </p>
        )}
        {parent && changeNote && <p className="text-ink-3">Ce qui a changé : {changeNote}</p>}
        {newerVersions > 0 && <p className="text-warn">Version remplacée par une analyse plus récente (voir l&apos;onglet suivant). Conservée pour l&apos;historique.</p>}
      </div>
    </div>
  );
}

/** Informations importantes publiées après la clôture de l'analyse. */
export function ImpactAlerts({ debateId, closed, impacts }: { debateId: string; closed: boolean; impacts: { id: number; reason: string; article: ArticleLite }[] }) {
  if (!closed || !impacts.length) return null;
  return (
    <div className="rounded-2xl border border-warn/30 bg-warn/[0.06] px-4 py-3">
      <p className="text-sm font-medium text-warn">Nouvelle information depuis cette analyse</p>
      <p className="mt-0.5 text-xs text-ink-2">L&apos;analyse ci-dessous a été faite sans ces éléments. Relancer crée une nouvelle version ; celle-ci est conservée.</p>
      <ul className="mt-2 space-y-2">
        {impacts.map((i) => (
          <li key={i.id} className="flex items-start gap-2 text-xs">
            <div className="min-w-0 flex-1">
              <a href={i.article.canonicalUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-ink hover:underline">
                {i.article.title}
              </a>
              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-ink-3">
                {i.article.source.name} · {i.article.publishedAt ? formatDateTime(i.article.publishedAt) : "non daté"} · {categoryLabel(i.article.categoryId)}
                <ConfirmationBadge level={i.article.confirmation} />
              </p>
            </div>
            <form action={dismissImpactAction}>
              <input type="hidden" name="impactId" value={i.id} />
              <button className="rounded-md p-1 text-ink-3 hover:bg-surface-3 hover:text-ink" aria-label="Ignorer cette information">
                <X className="size-3.5" />
              </button>
            </form>
          </li>
        ))}
      </ul>
      <form action={relaunchAnalysisAction} className="mt-3">
        <input type="hidden" name="debateId" value={debateId} />
        <button className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-bg hover:opacity-90">
          <RotateCcw className="size-3.5" /> Relancer l&apos;analyse (nouvelle version)
        </button>
      </form>
    </div>
  );
}

/** Actualités transmises aux agents, avec celles réellement citées. */
export function DebateNews({ used }: { used: { id: number; ref: string; cited: boolean; article: ArticleLite }[] }) {
  if (!used.length) return null;
  return (
    <div className="rounded-2xl border border-line bg-surface px-4 py-4 sm:px-5">
      <p className="mb-2 flex items-center gap-1.5 text-xs text-ink-3">
        <Newspaper className="size-3.5" /> Actualités transmises aux agents ({used.filter((u) => u.cited).length} citée{used.filter((u) => u.cited).length > 1 ? "s" : ""})
      </p>
      <ul className="space-y-2">
        {used.map((u) => (
          <li key={u.id} className="flex items-start gap-2 text-xs">
            <span className={u.cited ? "data shrink-0 font-semibold text-accent" : "data shrink-0 text-ink-3"}>{u.ref}</span>
            <div className="min-w-0 flex-1">
              <a href={u.article.canonicalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-start gap-1 text-ink hover:underline">
                {u.article.title}
                <ExternalLink className="mt-0.5 size-3 shrink-0 text-ink-3" />
              </a>
              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-ink-3">
                {u.article.source.name} · {u.article.publishedAt ? formatDateTime(u.article.publishedAt) : "non daté"} · {categoryLabel(u.article.categoryId)}
                <ConfirmationBadge level={u.article.confirmation} />
                {u.cited && <span className="text-accent">citée</span>}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
