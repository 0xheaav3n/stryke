import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Trophy } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { TeamCrest } from "@/components/ui/team-crest";
import { FavoriteStar } from "@/components/ui/favorite-star";
import { getFavorites } from "@/server/services/favorites";
import { Reveal } from "@/components/ui/reveal";
import { cn } from "@/lib/cn";
import { LeaguePicker } from "@/features/matches/league-picker";
import { leagueInfo } from "@/features/matches/league-logos";
import { fetchMissingTables, getTable, listTables, seasonStart } from "@/server/services/standings";
import { invalidateFootball } from "@/server/cache";
import { statOf } from "@/features/players/logic";

export const metadata = { title: "Classement" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default function StandingsPage({ searchParams }: { searchParams: SP }) {
  return (
    <>
      <PageHeader title="Classement" />
      <Reveal fallback={<div className="space-y-3"><Skeleton className="h-9" /><Skeleton className="h-[32rem]" /></div>}>
        <StandingsContent searchParams={searchParams} />
      </Reveal>
    </>
  );
}

const FORM: Record<string, string> = { V: "bg-pos", N: "bg-ink-3", D: "bg-neg" };

async function StandingsContent({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  // nouvelle ligue suivie : son classement est récupéré dès la première ouverture
  if (await fetchMissingTables()) invalidateFootball();
  const tables = await listTables();
  if (!tables.length) return <EmptyState icon={<Trophy className="size-5" />} title="Pas encore de classement">Les classements arrivent avec la prochaine mise à jour des données.</EmptyState>;
  const current = tables.find((t) => t.id === sp.c) ?? tables[0]!;
  const [{ rows }, favs] = await Promise.all([getTable(current.id), getFavorites()]);
  const info = leagueInfo(current);
  const stat = statOf(typeof sp.s === "string" ? sp.s : undefined).key;
  const y = seasonStart(new Date()).getUTCFullYear() % 100;

  // ancienne adresse de l'onglet Joueurs : il a sa propre page
  if (sp.v === "joueurs") redirect(`/joueurs?c=${encodeURIComponent(current.id)}&s=${stat}${typeof sp.q === "string" ? `&q=${encodeURIComponent(sp.q)}` : ""}`);
  const header = (
        <div className="flex items-center gap-2 px-4 pb-2 pt-3 sm:px-5">
          {info.logo && (
            // eslint-disable-next-line @next/next/no-img-element -- logo distant
            <img src={info.logo} alt="" className={cn("size-6 object-contain", info.dark && "brightness-0 invert")} />
          )}
          <h2 className="truncate text-lg font-semibold tracking-tight">{current.name}</h2>
          <span className="data shrink-0 text-sm text-ink-3">{y}/{y + 1}</span>
          <FavoriteStar kind="COMPETITION" refId={current.id} on={favs.competitions.has(current.id)} label={current.name} size="sm" />
          <LeaguePicker
            className="ml-auto"
            active={current.id}
            items={tables.map((t) => { const i = leagueInfo(t); return { id: t.id, name: t.name, code: i.code, logo: i.logo, dark: i.dark, href: `/classement?c=${encodeURIComponent(t.id)}` }; })}
          />
        </div>
  );
  const tabs = (
    <nav className="mb-4 flex gap-6 border-b border-line" aria-label="Vue">
      {[["Équipes", `/classement?c=${encodeURIComponent(current.id)}`, true], ["Joueurs", `/joueurs?c=${encodeURIComponent(current.id)}`, false]].map(([label, href, on]) => (
        <Link key={label as string} href={href as string} scroll={false} aria-current={on ? "page" : undefined} className={cn("relative pb-2.5 text-[15px]", on ? "font-semibold text-ink" : "text-ink-3 hover:text-ink-2")}>
          {label}
          {on && <span className="absolute inset-x-1 -bottom-px h-[3px] rounded-full bg-ink" />}
        </Link>
      ))}
    </nav>
  );

  return (
    <div>
      {tabs}
      <div className="overflow-hidden rounded-3xl border border-line bg-surface">
        {header}
        <table className="w-full text-[15px]">
          <thead>
            <tr className="text-[12px] text-ink-3">
              <th className="w-9 py-2 pl-4 text-left font-medium sm:pl-5" aria-label="Rang" />
              <th className="py-2 pl-1 text-left font-medium">Équipe</th>
              <th className="hidden py-2 text-center font-medium sm:table-cell">Forme</th>
              <th className="w-8 py-2 text-center font-medium">J</th>
              <th className="w-8 py-2 text-center font-medium">V</th>
              <th className="w-8 py-2 text-center font-medium">N</th>
              <th className="w-8 py-2 text-center font-medium">D</th>
              <th className="hidden w-12 py-2 text-center font-medium sm:table-cell">Diff</th>
              <th className="w-12 py-2 pr-4 text-center font-semibold text-ink-2 sm:pr-5">Pts</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const href = `/classement/club/${encodeURIComponent(r.teamId)}?c=${encodeURIComponent(current.id)}`;
              const cell = "data py-3.5 text-center";
              return (
                <tr key={r.teamId} className="group relative border-t border-line transition-colors hover:bg-surface-2">
                  <td className="data py-3.5 pl-4 text-ink-3 sm:pl-5">{r.position}</td>
                  <td className="max-w-0 py-3.5 pl-1">
                    <Link href={href} className="flex min-w-0 items-center gap-3 after:absolute after:inset-0">
                      <TeamCrest src={r.team.crestUrl} short={r.team.shortName} name={r.team.name} size="sm" />
                      <span className="truncate">{r.team.shortName.length > 3 && r.team.shortName !== r.team.shortName.toUpperCase() ? r.team.shortName : r.team.name}</span>
                    </Link>
                  </td>
                  <td className="hidden py-3.5 sm:table-cell">
                    <span className="flex justify-center gap-[3px]">
                      {[...r.form].map((x, i) => <i key={i} className={cn("size-2 rounded-full", FORM[x])} />)}
                    </span>
                  </td>
                  <td className={cell}>{r.played}</td>
                  <td className={cell}>{r.won}</td>
                  <td className={cell}>{r.draw}</td>
                  <td className={cell}>{r.lost}</td>
                  <td className={cn(cell, "hidden text-ink-2 sm:table-cell")}>{r.goalsFor - r.goalsAgainst > 0 ? "+" : ""}{r.goalsFor - r.goalsAgainst}</td>
                  <td className={cn(cell, "pr-4 font-semibold sm:pr-5")}>{r.points}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-ink-3">Touche un club pour voir sa fiche : derniers matchs, bilan de la saison, buteurs.</p>
    </div>
  );
}
