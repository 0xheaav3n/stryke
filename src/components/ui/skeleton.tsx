import { cn } from "@/lib/cn";

export function Skeleton({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={cn("shimmer rounded-xl", className)} style={style} />;
}

export function PageSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Chargement">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-[92px]" />
        ))}
      </div>
      <Skeleton className="h-56" />
      <Skeleton className="h-40" />
    </div>
  );
}

/** Ligne de match en chargement : heure, deux écussons et noms, score. */
function RowSkeleton({ w1, w2 }: { w1: number; w2: number }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <Skeleton className="h-3 w-10" />
      <div className="flex-1 space-y-2">
        <div className="flex items-center gap-2.5">
          <Skeleton className="size-6 rounded-full" />
          <Skeleton className="h-3" style={{ width: w1 }} />
        </div>
        <div className="flex items-center gap-2.5">
          <Skeleton className="size-6 rounded-full" />
          <Skeleton className="h-3" style={{ width: w2 }} />
        </div>
      </div>
      <Skeleton className="h-3 w-4" />
    </div>
  );
}

/** Liste des matchs en chargement, à la forme réelle (recherche, jours, filtres, championnat, lignes). */
export function MatchesSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Chargement">
      <div className="flex gap-2">
        <Skeleton className="h-11 flex-1 rounded-xl" />
        <Skeleton className="h-11 w-28 rounded-xl" />
      </div>
      <div className="flex gap-1.5 overflow-hidden">
        {Array.from({ length: 7 }).map((_, i) => (
          <Skeleton key={i} className="h-[52px] w-[52px] shrink-0 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-10 rounded-2xl" />
      {[4, 2].map((n, b) => (
        <div key={b}>
          <div className="mb-2 mt-3 flex items-center gap-2.5 px-1">
            <Skeleton className="size-7 rounded-lg" />
            <Skeleton className="h-3.5 w-24" />
          </div>
          <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
            {Array.from({ length: n }).map((_, i) => (
              <RowSkeleton key={i} w1={[110, 90, 128, 100][i % 4]!} w2={[84, 120, 76, 96][i % 4]!} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Accueil en chargement, à la forme réelle (titre, stories, trois chiffres, direct, avis du Lab). */
export function HomeSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Chargement">
      <div className="space-y-2">
        <Skeleton className="h-3 w-32" />
        <Skeleton className="h-8 w-36" />
        <Skeleton className="h-3 w-52" />
      </div>
      <div className="flex gap-3 overflow-hidden">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="flex shrink-0 flex-col items-center gap-1.5">
            <Skeleton className="size-[60px] rounded-full" />
            <Skeleton className="h-2.5 w-10" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="space-y-2 rounded-2xl border border-line bg-surface px-3 py-2.5">
            <Skeleton className="h-2.5 w-14" />
            <Skeleton className="h-5 w-16" />
            <Skeleton className="h-2.5 w-12" />
          </div>
        ))}
      </div>
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="px-4 pt-3">
          <Skeleton className="h-3 w-20" />
        </div>
        <RowSkeleton w1={110} w2={90} />
        <RowSkeleton w1={96} w2={120} />
      </div>
      <div className="space-y-3 rounded-2xl border border-line bg-surface p-4">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="h-5 w-52" />
        <Skeleton className="h-12" />
        <Skeleton className="h-12" />
      </div>
    </div>
  );
}
