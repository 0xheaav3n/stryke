import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Star } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { TeamCrest } from "@/components/ui/team-crest";
import { PlayerPhoto } from "@/components/ui/player-photo";
import { cn } from "@/lib/cn";
import { SearchBox } from "@/features/search/search-box";
import { leagueInfo } from "@/features/matches/league-logos";
import { searchAll } from "@/server/services/search";
import { getFavorites } from "@/server/services/favorites";
import { knownPhotos } from "@/server/services/player-photos";

export const metadata = { title: "Rechercher" };

type SP = Promise<Record<string, string | string[] | undefined>>;
const WHEN = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

export default function SearchPage({ searchParams }: { searchParams: SP }) {
  return (
    <>
      <PageHeader title="Rechercher" />
      <Suspense fallback={<Skeleton className="h-12" />}>
        <SearchContent searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function SearchContent({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 60) : "";
  return (
    <div className="space-y-5">
      <SearchBox initial={q} />
      <Suspense key={q} fallback={<Skeleton className="h-72 rounded-3xl" />}>
        <Results q={q} />
      </Suspense>
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">{title}</h2>
      <ul className="divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface">{children}</ul>
    </section>
  );
}
const Row = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <li>
    <Link href={href} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-surface-2">
      {children}
    </Link>
  </li>
);

async function Results({ q }: { q: string }) {
  if (q.trim().length < 2) return <p className="px-1 text-sm text-ink-3">Tape au moins 2 lettres. Les accents ne comptent pas : « atletico » trouve « Atlético ».</p>;
  const now = new Date();
  const [r, favs] = await Promise.all([searchAll(q, now), getFavorites()]);
  if (!r || (!r.teams.length && !r.competitions.length && !r.players.length)) return <p className="px-1 text-sm text-ink-3">Aucun résultat pour « {q} ».</p>;
  const photos = await knownPhotos(r.players.map((p) => p.playerRef));
  return (
    <div className="space-y-5">
      {r.teams.length > 0 && (
        <Block title="Équipes">
          {r.teams.map((t) => (
            <Row key={t.id} href={`/classement/club/${encodeURIComponent(t.id)}`}>
              <TeamCrest src={t.crestUrl} short={t.shortName} name={t.name} size="md" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold">{t.name}</span>
                {t.country && <span className="block truncate text-xs text-ink-3">{t.country}</span>}
              </span>
              {favs.teams.has(t.id) && <Star className="size-4 fill-warn text-warn" aria-label="Suivie" />}
            </Row>
          ))}
        </Block>
      )}
      {r.matches.length > 0 && (
        <Block title="Matchs">
          {r.matches.map((m) => (
            <Row key={m.id} href={`/matches/${encodeURIComponent(m.id)}`}>
              <span className="flex shrink-0 -space-x-2">
                <TeamCrest src={m.homeTeam.crestUrl} short={m.homeTeam.shortName} name={m.homeTeam.name} size="sm" />
                <TeamCrest src={m.awayTeam.crestUrl} short={m.awayTeam.shortName} name={m.awayTeam.name} size="sm" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold">
                  {m.homeTeam.name} – {m.awayTeam.name}
                </span>
                <span className={cn("block truncate text-xs", m.status === "LIVE" ? "text-neg" : "text-ink-3")}>
                  {m.status === "LIVE" ? `● En direct${m.minute ? ` · ${m.minute}'` : ""}` : `${WHEN.format(m.kickoff)} · ${m.competition.name}`}
                </span>
              </span>
              {m.homeScore != null && m.status !== "SCHEDULED" && (
                <b className="data shrink-0">
                  {m.homeScore}-{m.awayScore}
                </b>
              )}
            </Row>
          ))}
        </Block>
      )}
      {r.players.length > 0 && (
        <Block title="Joueurs">
          {r.players.map((p) => (
            <Row key={p.playerRef} href={`/classement/joueur/${encodeURIComponent(p.playerRef)}`}>
              <span className="relative shrink-0">
                <PlayerPhoto src={photos.get(p.playerRef)} name={p.name} />
                {p.team && <TeamCrest src={p.team.crestUrl} short={p.team.shortName} name={p.team.name} size="xs" className="absolute -bottom-0.5 -right-1" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold">{p.name}</span>
                <span className="block truncate text-xs text-ink-3">
                  {p.team?.name ?? "—"} · {p.goals} but{p.goals > 1 ? "s" : ""} · {p.assists} passe{p.assists > 1 ? "s" : ""} décisive{p.assists > 1 ? "s" : ""}
                </span>
              </span>
            </Row>
          ))}
        </Block>
      )}
      {r.competitions.length > 0 && (
        <Block title="Ligues">
          {r.competitions.map((c) => {
            const i = leagueInfo(c);
            return (
              <Row key={c.id} href={`/classement?c=${encodeURIComponent(c.id)}`}>
                <span className="grid size-8 shrink-0 place-items-center">
                  {i.logo ? (
                    // eslint-disable-next-line @next/next/no-img-element -- logo distant
                    <img src={i.logo} alt="" className={cn("size-6 object-contain", i.dark && "logo-mono")} />
                  ) : (
                    <span className="text-xs font-bold text-ink-3">{i.code}</span>
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold">{c.name}</span>
                  {c.country && <span className="block truncate text-xs text-ink-3">{c.country}</span>}
                </span>
                {favs.competitions.has(c.id) && <Star className="size-4 fill-warn text-warn" aria-label="Suivie" />}
              </Row>
            );
          })}
        </Block>
      )}
    </div>
  );
}
