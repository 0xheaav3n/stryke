import Link from "next/link";
import { connection } from "next/server";
import { Newspaper, Search, SlidersHorizontal, Zap } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { DigestList } from "@/features/news/digest-list";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/cn";
import { ArticleCard } from "@/features/news/article-card";
import { CollectButton } from "@/features/news/collect-button";
import { isServerless } from "@/server/runtime";
import { SourcesHealth } from "@/features/news/sources-health";
import { NEWS_CATEGORIES } from "@/server/news/categories";
import { getNewsDigest, getNewsFeed, getNewsFilterOptions, getSourcesHealth, type NewsFilters } from "@/server/services/news";
import { startNewsScheduler } from "@/server/news/scheduler";
import { Reveal } from "@/components/ui/reveal";

export const metadata = { title: "Actualité" };

type SP = Record<string, string | string[] | undefined>;

const TABS = [
  { id: "fil", label: "Fil" },
  { id: "absences", label: "Absences", cats: ["INJURY", "SUSPENSION", "RETURN"] },
  { id: "compos", label: "Compos", cats: ["OFFICIAL_LINEUP", "PROBABLE_LINEUP"] },
  { id: "mercato", label: "Mercato", cats: ["TRANSFER"] },
  { id: "medias", label: "Vidéos & réseaux" },
  { id: "sources", label: "Sources" },
] as const;

export default function NewsPage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <>
      <PageHeader
        eyebrow="Intelligence feed"
        title="Actualité"
        description="L'essentiel des dernières 48 h en quelques points, chacun relié à son article."
        action={isServerless() ? undefined : <CollectButton />}
      />
      <Reveal
        fallback={
          <div className="space-y-3">
            <Skeleton className="h-10" />
            <Skeleton className="h-36" />
            <Skeleton className="h-36" />
          </div>
        }
      >
        <NewsContent searchParams={searchParams} />
      </Reveal>
    </>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

async function NewsContent({ searchParams }: { searchParams: Promise<SP> }) {
  await connection();
  await startNewsScheduler();
  const sp = await searchParams;
  const tab = TABS.find((t) => t.id === one(sp.tab)) ?? TABS[0];
  const now = new Date();
  const filters: NewsFilters = {
    q: one(sp.q),
    cat: one(sp.cat),
    club: one(sp.club),
    comp: one(sp.comp),
    media: one(sp.media),
    player: one(sp.player),
    period: one(sp.period),
    saved: one(sp.saved) === "1",
    type: tab.id === "medias" ? "MEDIA" : undefined,
    cats: "cats" in tab ? [...tab.cats] : undefined,
  };
  const [health, options] = await Promise.all([getSourcesHealth(now), getNewsFilterOptions()]);
  const live = health.sources.filter((s) => s.freshness === "LIVE").length;
  const reachable = health.sources.filter((s) => s.lastSuccessAt).length;
  const lastSuccess = health.sources.reduce<Date | null>((m, s) => (s.lastSuccessAt && (!m || s.lastSuccessAt > m) ? s.lastSuccessAt : m), null);
  const qs = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, one(v)])), ...patch })) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/news?${s}` : "/news";
  };
  const activeFilters = ["q", "cat", "club", "comp", "media", "player", "period", "saved"].filter((k) => one(sp[k]));

  return (
    <div className="space-y-4">
      {/* État de la collecte : « en direct » seulement si les sources sont à l'heure */}
      <Link href={qs({ tab: "sources" })} className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2.5 text-xs">
        <span className={cn("size-2 shrink-0 rounded-full", live ? "bg-pos" : reachable ? "bg-warn" : "bg-neg")} />
        <span className="min-w-0 flex-1 text-ink-2">
          {reachable
            ? `Mise à jour automatique · dernière actualité collectée ${lastSuccess ? lastSuccess.toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—"}`
            : "Première collecte des actualités en cours…"}
        </span>
        <span className="shrink-0 text-ink-3">Détails</span>
      </Link>

      {/* Onglets */}
      <nav className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0" aria-label="Rubriques">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={qs({ tab: t.id === "fil" ? undefined : t.id })}
            aria-current={t.id === tab.id ? "page" : undefined}
            className={cn("shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium", t.id === tab.id ? "border-accent/40 bg-accent/10 text-accent" : "border-line bg-surface text-ink-2")}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab.id === "fil" && !activeFilters.length && <Essentials />}

      {tab.id === "sources" ? (
        <SourcesHealth data={health} now={now} />
      ) : (
        <>
          {tab.id === "fil" && <h2 className="pt-1 text-sm font-semibold text-ink-2">Tous les articles</h2>}
          <form action="/news" className="space-y-2">
            {tab.id !== "fil" && <input type="hidden" name="tab" value={tab.id} />}
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
              <input name="q" defaultValue={filters.q} placeholder="Mot-clé, joueur, club…" className="field pl-9" />
            </div>
            <details className="rounded-xl border border-line bg-surface" open={activeFilters.some((k) => k !== "q")}>
              <summary className="flex cursor-pointer items-center gap-2 px-3 py-2.5 text-xs text-ink-2">
                <SlidersHorizontal className="size-3.5" /> Filtres{activeFilters.length ? ` (${activeFilters.length})` : ""}
              </summary>
              <div className="grid gap-2 border-t border-line p-3 sm:grid-cols-3">
                <Select name="cat" value={filters.cat} label="Catégorie" options={NEWS_CATEGORIES.map((c) => ({ id: c.id, name: c.label }))} />
                <Select name="club" value={filters.club} label="Club" options={options.clubs} />
                <Select name="comp" value={filters.comp} label="Compétition" options={options.comps} />
                <Select name="media" value={filters.media} label="Média" options={options.sources} />
                <Select name="period" value={filters.period} label="Date" options={[{ id: "24h", name: "24 dernières heures" }, { id: "7d", name: "7 derniers jours" }, { id: "30d", name: "30 derniers jours" }]} />
                <label className="text-[11px] text-ink-3">
                  Joueur ou entraîneur
                  <input name="player" defaultValue={filters.player} className="field mt-1" placeholder="Nom" />
                </label>
                <label className="flex items-center gap-2 text-xs text-ink-2">
                  <input type="checkbox" name="saved" value="1" defaultChecked={filters.saved} className="accent-[#c5f368]" /> Enregistrés uniquement
                </label>
              </div>
            </details>
            <div className="flex gap-2">
              <button className="rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-bg">Appliquer</button>
              {activeFilters.length > 0 && (
                <Link href={qs({ q: undefined, cat: undefined, club: undefined, comp: undefined, media: undefined, player: undefined, period: undefined, saved: undefined })} className="rounded-lg border border-line-strong px-3 py-2 text-xs text-ink-2">
                  Effacer
                </Link>
              )}
            </div>
          </form>
          <Feed filters={filters} now={now} reachable={reachable} more={one(sp.n) === "all"} moreHref={qs({ n: "all" })} />
        </>
      )}
    </div>
  );
}

async function Essentials() {
  const digest = await getNewsDigest();
  if (!digest?.items.length) return null;
  return (
    <Card>
      <CardHeader title="L'essentiel" icon={<Zap className="size-4" />} hint={`Résumé automatique · ${new Date(digest.generatedAt).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`} />
      <div className="p-4 sm:p-5">
        <DigestList items={digest.items} />
      </div>
    </Card>
  );
}

async function Feed({ filters, now, reachable, more, moreHref }: { filters: NewsFilters; now: Date; reachable: number; more: boolean; moreHref: string }) {
  const all = await getNewsFeed(filters, now);
  // même information reprise par plusieurs flux : un seul article
  const seen = new Set<string>();
  const unique = all.filter((a) => {
    const k = a.title.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, " ").trim().slice(0, 60);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const items = more ? unique : unique.slice(0, 12);
  if (!items.length)
    return (
      <EmptyState icon={<Newspaper className="size-4" />} title={reachable ? "Aucune actualité pertinente" : "Aucune actualité collectée"}>
        {reachable
          ? "Rien ne correspond à ces critères dans les sources collectées."
          : "Aucune source n'a encore répondu. Voir l'onglet Sources pour l'état de chaque fournisseur ; aucun contenu n'est inventé pour combler ce vide."}
      </EmptyState>
    );
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {items.map((a) => (
        <ArticleCard key={a.id} a={a} now={now} />
      ))}
      {!more && unique.length > items.length && (
        <Link href={moreHref} className="rounded-xl border border-line bg-surface py-3 text-center text-xs font-medium text-ink-2 lg:col-span-2">
          Voir plus d&apos;articles ({unique.length - items.length})
        </Link>
      )}
    </div>
  );
}

function Select({ name, value, label, options }: { name: string; value?: string; label: string; options: { id: string; name: string }[] }) {
  return (
    <label className="text-[11px] text-ink-3">
      {label}
      <select name={name} defaultValue={value ?? ""} className="field mt-1">
        <option value="">Tous</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
}
