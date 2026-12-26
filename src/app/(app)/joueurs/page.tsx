import { connection } from "next/server";
import { Users } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { Reveal } from "@/components/ui/reveal";
import { cn } from "@/lib/cn";
import { LeaguePicker } from "@/features/matches/league-picker";
import { leagueInfo } from "@/features/matches/league-logos";
import { fetchMissingTables, listTables, seasonStart } from "@/server/services/standings";
import { invalidateFootball } from "@/server/cache";
import { PlayersView } from "@/features/players/players-view";
import { statOf } from "@/features/players/logic";

export const metadata = { title: "Joueurs" };

type SP = Promise<Record<string, string | string[] | undefined>>;

/** Onglet Joueurs : classements des joueurs par statistique dans chaque ligue, recherche, fiches joueur. */
export default function PlayersPage({ searchParams }: { searchParams: SP }) {
  return (
    <>
      <PageHeader title="Joueurs" />
      <Reveal fallback={<div className="space-y-3"><Skeleton className="h-11" /><Skeleton className="h-[32rem]" /></div>}>
        <PlayersContent searchParams={searchParams} />
      </Reveal>
    </>
  );
}

async function PlayersContent({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  if (await fetchMissingTables()) invalidateFootball();
  const tables = await listTables();
  if (!tables.length) return <EmptyState icon={<Users className="size-5" />} title="Pas encore de joueurs">Les statistiques des joueurs arrivent avec la prochaine mise à jour des données.</EmptyState>;
  const current = tables.find((t) => t.id === sp.c) ?? tables[0]!;
  const info = leagueInfo(current);
  const stat = statOf(typeof sp.s === "string" ? sp.s : undefined).key;
  const y = seasonStart(new Date()).getUTCFullYear() % 100;
  const header = (
    <div className="flex items-center gap-2 px-4 pb-2 pt-3 sm:px-5">
      {info.logo && (
        // eslint-disable-next-line @next/next/no-img-element -- logo distant
        <img src={info.logo} alt="" className={cn("size-6 object-contain", info.dark && "brightness-0 invert")} />
      )}
      <h2 className="truncate text-lg font-semibold tracking-tight">{current.name}</h2>
      <span className="data shrink-0 text-sm text-ink-3">{y}/{y + 1}</span>
      <LeaguePicker
        className="ml-auto"
        active={current.id}
        items={tables.map((t) => {
          const i = leagueInfo(t);
          return { id: t.id, name: t.name, code: i.code, logo: i.logo, dark: i.dark, href: `/joueurs?c=${encodeURIComponent(t.id)}&s=${stat}` };
        })}
      />
    </div>
  );
  return <PlayersView competition={current} stat={stat} q={typeof sp.q === "string" ? sp.q : ""} header={header} />;
}
