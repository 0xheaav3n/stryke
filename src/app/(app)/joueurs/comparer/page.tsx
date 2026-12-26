import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { Search } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { TeamCrest } from "@/components/ui/team-crest";
import { PlayerPhoto } from "@/components/ui/player-photo";
import { BackButton } from "@/components/layout/back-button";
import { cn } from "@/lib/cn";
import { compareRows } from "@/features/players/compare";
import { POSITION } from "@/features/players/logic";
import { getPlayerPage, searchPlayers } from "@/server/services/players";
import { knownPhotos } from "@/server/services/player-photos";

export const metadata = { title: "Comparer deux joueurs" };

type SP = Promise<Record<string, string | string[] | undefined>>;
const str = (v: string | string[] | undefined) => (typeof v === "string" && v ? v.slice(0, 120) : undefined);

export default function ComparePage({ searchParams }: { searchParams: SP }) {
  return (
    <>
      <PageHeader title="Comparer" />
      <Suspense fallback={<Skeleton className="h-96 rounded-3xl" />}>
        <CompareContent searchParams={searchParams} />
      </Suspense>
    </>
  );
}

type PlayerPage = NonNullable<Awaited<ReturnType<typeof getPlayerPage>>>;

function Head({ p, photo, a, other }: { p: PlayerPage; photo: string | undefined; a: string; other: "a" | "b" }) {
  return (
    <div className="min-w-0 flex-1 text-center">
      <span className="relative mx-auto block w-fit">
        <PlayerPhoto src={photo} name={p.name} size="xl" />
        {p.team && <TeamCrest src={p.team.crestUrl} short={p.team.shortName} name={p.team.name} size="sm" className="absolute -bottom-1 -right-1" />}
      </span>
      <Link href={`/classement/joueur/${encodeURIComponent(p.playerRef)}`} className="mt-2 block truncate font-semibold hover:underline">
        {p.name}
      </Link>
      <p className="truncate text-xs text-ink-3">{[p.team?.name, p.position ? POSITION[p.position] : null].filter(Boolean).join(" · ")}</p>
      {other === "b" && (
        <Link href={`/joueurs/comparer?a=${encodeURIComponent(a)}`} className="mt-1 inline-block text-xs font-medium text-accent">
          Changer
        </Link>
      )}
    </div>
  );
}

async function CompareContent({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const a = str(sp.a), b = str(sp.b), q = str(sp.q) ?? "";
  if (!a) notFound();
  const now = new Date();
  const [pa, pb] = await Promise.all([getPlayerPage(a, now), b ? getPlayerPage(b, now) : null]);
  if (!pa) notFound();
  const photos = await knownPhotos([a, ...(b ? [b] : [])]);

  if (!pb) {
    const found = q.trim().length >= 2 ? (await searchPlayers(q, now, 12)).filter((p) => p.playerRef !== a) : [];
    const fp = await knownPhotos(found.map((p) => p.playerRef));
    return (
      <div className="space-y-4">
        <BackButton fallback={`/classement/joueur/${encodeURIComponent(a)}`} label="Retour" className="size-10" />
        <div className="flex items-start gap-3 rounded-3xl border border-line bg-surface p-4">
          <Head p={pa} photo={photos.get(pa.playerRef)} a={a} other="a" />
          <span className="mt-10 font-extrabold text-ink-3">VS</span>
          <div className="min-w-0 flex-1 text-center">
            <span className="mx-auto grid size-24 place-items-center rounded-full border-2 border-dashed border-line-strong text-3xl text-ink-3">?</span>
            <p className="mt-2 text-sm text-ink-3">Choisis un joueur</p>
          </div>
        </div>
        <form action="/joueurs/comparer" className="relative" role="search">
          <input type="hidden" name="a" value={a} />
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
          <input name="q" defaultValue={q} autoFocus placeholder="Nom du second joueur…" className="field min-h-12 pl-10 text-base" autoComplete="off" enterKeyHint="search" />
        </form>
        {found.length > 0 && (
          <ul className="divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface">
            {found.map((p) => (
              <li key={p.playerRef}>
                <Link href={`/joueurs/comparer?a=${encodeURIComponent(a)}&b=${encodeURIComponent(p.playerRef)}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-surface-2">
                  <PlayerPhoto src={fp.get(p.playerRef)} name={p.name} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold">{p.name}</span>
                    <span className="block truncate text-xs text-ink-3">
                      {p.team?.name ?? "—"} · {p.goals} but{p.goals > 1 ? "s" : ""}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {q.trim().length >= 2 && !found.length && <p className="px-1 text-sm text-ink-3">Aucun joueur trouvé pour « {q} ».</p>}
      </div>
    );
  }

  const rows = compareRows({ season: pa.season, props: pa.props, nextScore: pa.chances?.score ?? null }, { season: pb.season, props: pb.props, nextScore: pb.chances?.score ?? null });
  const dots = (p: PlayerPage) =>
    [...p.games]
      .slice(0, 5)
      .reverse()
      .map((g, i) => <i key={i} className={cn("size-2.5 rounded-full", g.goals > 0 ? "bg-pos" : "bg-surface-3")} title={g.goals > 0 ? "a marqué" : "n'a pas marqué"} />);
  return (
    <div className="space-y-4">
      <BackButton fallback={`/classement/joueur/${encodeURIComponent(a)}`} label="Retour" className="size-10" />
      <div className="flex items-start gap-3 rounded-3xl border border-line bg-surface p-4">
        <Head p={pa} photo={photos.get(pa.playerRef)} a={a} other="a" />
        <span className="mt-10 font-extrabold text-ink-3">VS</span>
        <Head p={pb} photo={photos.get(pb.playerRef)} a={a} other="b" />
      </div>
      <ul className="divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center gap-2 px-4 py-3">
            <b className={cn("data w-16 text-base", r.better === "a" ? "text-pos" : "text-ink")}>{r.a}</b>
            <span className="min-w-0 flex-1 text-center text-[13px] text-ink-3">{r.label}</span>
            <b className={cn("data w-16 text-right text-base", r.better === "b" ? "text-pos" : "text-ink")}>{r.b}</b>
          </li>
        ))}
        <li className="flex items-center gap-2 px-4 py-3">
          <span className="flex w-16 gap-1">{dots(pa)}</span>
          <span className="min-w-0 flex-1 text-center text-[13px] text-ink-3">A marqué (5 derniers)</span>
          <span className="flex w-16 justify-end gap-1">{dots(pb)}</span>
        </li>
      </ul>
      <p className="px-1 text-center text-xs text-ink-3">Saison en cours, toutes compétitions. En vert : le meilleur des deux.</p>
    </div>
  );
}
