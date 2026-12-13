import { AlertTriangle, Bookmark, BookmarkCheck, ExternalLink, PlayCircle, AtSign } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDateTime, formatRelative } from "@/lib/format";
import { cn } from "@/lib/cn";
import { categoryLabel } from "@/server/news/categories";
import { toggleSaveArticleAction } from "@/server/actions/news";
import type { FeedArticle } from "@/server/services/news";
import { ConfirmationBadge } from "./confirmation-badge";

/** Carte d'actualité : titre original, source, dates, catégorie, entités, résumé court, niveau, lien vers l'original. */
export function ArticleCard({ a, now }: { a: FeedArticle; now: Date }) {
  const clubs = [...new Map(a.entities.filter((e) => e.team).map((e) => [e.team!.id, e.team!.shortName || e.team!.name])).values()];
  const people = [...new Set(a.entities.filter((e) => e.kind === "PLAYER" || e.kind === "COACH").map((e) => e.name))];
  const conflicts = [...a.conflictsA.map((c) => c.articleB), ...a.conflictsB.map((c) => c.articleA)];
  const MediaIcon = a.mediaType === "VIDEO" ? PlayCircle : a.mediaType === "SOCIAL" ? AtSign : null;
  return (
    <article className="rounded-2xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-3">
        <span className="font-medium text-ink-2">{a.source.name}</span>
        {a.author && <span>· {a.author}</span>}
        <span>·</span>
        {a.publishedAt ? (
          <time dateTime={a.publishedAt.toISOString()} title={`Publié le ${formatDateTime(a.publishedAt)}`}>
            {formatRelative(a.publishedAt, now)}
          </time>
        ) : (
          <span className="text-warn">non daté par la source</span>
        )}
      </div>
      <h3 className="mt-1.5 text-[15px] font-semibold leading-snug">
        <a href={a.canonicalUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
          {MediaIcon && <MediaIcon className="mr-1 inline size-4 -translate-y-px text-accent" />}
          {a.title}
        </a>
      </h3>
      {a.summary && a.summary !== a.title && <p className="mt-1.5 line-clamp-3 text-sm leading-relaxed text-ink-2">{a.summary}</p>}
      {a.summaryBy === "OLLAMA" && <p className="mt-1 text-[10px] text-ink-3">Résumé IA locale, tiré du titre et de l&apos;extrait du flux uniquement.</p>}

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <ConfirmationBadge level={a.confirmation} />
        <Badge>{categoryLabel(a.categoryId)}</Badge>
        {clubs.map((c) => (
          <Badge key={c} tone="accent">{c}</Badge>
        ))}
        {people.slice(0, 4).map((p) => (
          <Badge key={p}>{p}</Badge>
        ))}
        {a.matches.slice(0, 2).map((m) => (
          <a key={m.id} href={`/matches/${encodeURIComponent(m.matchId)}`} className="rounded-md border border-line-strong px-1.5 py-0.5 text-[11px] text-ink-2 hover:text-ink">
            {m.match.homeTeam.shortName} – {m.match.awayTeam.shortName}
            {m.confidence < 1 && <span className="text-ink-3"> (prob.)</span>}
          </a>
        ))}
      </div>

      {conflicts.length > 0 && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-neg">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span>
            Contredite par{" "}
            {conflicts.map((c, i) => (
              <span key={c.canonicalUrl}>
                {i > 0 && ", "}
                <a href={c.canonicalUrl} target="_blank" rel="noopener noreferrer" className="underline">{c.source.name}</a>
              </span>
            ))}
          </span>
        </p>
      )}

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3 text-[11px] text-ink-3">
        <span>
          Collecté {formatDateTime(a.fetchedAt)}
          {a.source.notes ? ` · ${a.source.notes}` : ""}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <form action={toggleSaveArticleAction}>
            <input type="hidden" name="articleId" value={a.id} />
            <button className={cn("rounded-md p-1.5 hover:bg-surface-3", a.savedAt ? "text-accent" : "text-ink-3")} aria-label={a.savedAt ? "Retirer des enregistrés" : "Enregistrer"}>
              {a.savedAt ? <BookmarkCheck className="size-4" /> : <Bookmark className="size-4" />}
            </button>
          </form>
          <a href={a.canonicalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-line-strong px-2 py-1 text-ink-2 hover:text-ink">
            Lire l&apos;original <ExternalLink className="size-3" />
          </a>
        </div>
      </div>
    </article>
  );
}
