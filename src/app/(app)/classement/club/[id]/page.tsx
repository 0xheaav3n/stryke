import Link from "next/link";
import { notFound } from "next/navigation";
import { after, connection } from "next/server";
import { ChevronRight } from "lucide-react";
import { BackButton } from "@/components/layout/back-button";
import { Skeleton } from "@/components/ui/skeleton";
import { TeamCrest } from "@/components/ui/team-crest";
import { FavoriteStar } from "@/components/ui/favorite-star";
import { getFavorites } from "@/server/services/favorites";
import { Reveal } from "@/components/ui/reveal";
import { cn } from "@/lib/cn";
import { formOf, ordinal, resultOf, seasonRecord } from "@/features/standings/logic";
import { readable } from "@/features/matches/summary";
import { getTeamPage } from "@/server/services/standings";
import { knownPhotos, photosFor } from "@/server/services/player-photos";
import { PlayerPhoto } from "@/components/ui/player-photo";

export const metadata = { title: "Club" };

type Params = Promise<{ id: string }>;
type SP = Promise<Record<string, string | string[] | undefined>>;

export default function ClubPage({ params, searchParams }: { params: Params; searchParams: SP }) {
  return (
    <Reveal fallback={<div className="space-y-3"><Skeleton className="h-48" /><Skeleton className="h-64" /></div>}>
      <ClubContent params={params} searchParams={searchParams} />
    </Reveal>
  );
}

const PILL: Record<string, string> = { V: "bg-pos", N: "bg-ink-3", D: "bg-neg" };
const fr1 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const day = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "Europe/Paris" });
const dayTime = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const pct = (a: number, n: number) => (n ? `${Math.round((a / n) * 100)} %` : "–");

async function ClubContent({ params, searchParams }: { params: Params; searchParams: SP }) {
  await connection();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const [data, favs] = await Promise.all([getTeamPage(decodeURIComponent(id), new Date()), getFavorites()]);
  if (!data) notFound();
  const { team, color, standings, games, upcoming, scorers } = data;
  const ink = readable(color);
  const photos = await knownPhotos(scorers.map((s) => s.playerRef));
  after(() => photosFor(scorers.map((s) => ({ playerRef: s.playerRef, name: s.name, team: team.name })), 6, 12_000).catch(() => {}));
  const rec = seasonRecord(games);
  const form = formOf(games);
  const back = typeof sp.c === "string" ? `/classement?c=${encodeURIComponent(sp.c)}` : "/classement";

  return (
    <div>
      {/* en-tête : halo à la couleur du club */}
      <header className="relative -mx-4 -mt-5 overflow-hidden px-4 pb-6 pt-4 sm:mx-0 sm:mt-0 sm:rounded-3xl sm:border sm:border-line sm:px-6">
        <div aria-hidden className="absolute -left-20 -top-24 size-80 rounded-full opacity-40 blur-[80px]" style={{ background: color }} />
        <div className="relative">
          <BackButton fallback={back} label="Retour" className="size-10" />
          <div className="mt-4 flex items-center gap-4">
            <TeamCrest src={team.crestUrl} short={team.shortName} name={team.name} size="xl" className="drop-shadow-[0_8px_18px_rgba(0,0,0,0.55)]" />
            <div className="min-w-0">
              <h1 className="text-[30px] font-semibold leading-[1.05] tracking-tight">{team.name}</h1>
              <FavoriteStar kind="TEAM" refId={team.id} on={favs.teams.has(team.id)} label={team.name} className="mt-2" />
              {team.country && <p className="mt-1 text-sm text-ink-2">{team.country}</p>}
              {form && (
                <span className="mt-2 flex gap-[3px]" aria-label={`Forme : ${form}`}>
                  {[...form].map((r, i) => <i key={i} className={cn("grid size-[18px] place-items-center rounded text-[9px] font-bold not-italic text-bg", PILL[r])}>{r}</i>)}
                </span>
              )}
            </div>
          </div>
          {standings.length > 0 && (
            <div className="mt-5 flex flex-wrap gap-2">
              {standings.map((s) => (
                <Link key={s.competitionId} href={`/classement?c=${encodeURIComponent(s.competitionId)}`} className="rounded-2xl border border-line bg-surface/70 px-3.5 py-2 backdrop-blur-sm hover:bg-surface-2">
                  <p className="text-[11px] text-ink-3">{s.competition.name}</p>
                  <p className="data text-sm">
                    <b className="text-base" style={{ color: ink }}>{ordinal(s.position)}</b> <span className="text-ink-2">· {s.points} pts · {s.won}V {s.draw}N {s.lost}D</span>
                  </p>
                </Link>
              ))}
            </div>
          )}
        </div>
      </header>

      {upcoming.length > 0 && (
        <>
          <Title>Prochains matchs</Title>
          <div className="space-y-2">
            {upcoming.map((m) => {
              const home = m.homeTeamId === team.id;
              const opp = home ? m.awayTeam : m.homeTeam;
              return (
                <Link key={m.id} href={`/matches/${encodeURIComponent(m.id)}`} className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-3.5 py-3 hover:bg-surface-2">
                  <TeamCrest src={opp.crestUrl} short={opp.shortName} name={opp.name} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold"><span className="font-normal text-ink-3">{home ? "contre" : "à"}</span> {opp.name}</p>
                    <p className="truncate text-xs text-ink-2">{m.competition.name} · {m.status === "LIVE" ? <span className="text-neg">en direct</span> : dayTime.format(m.kickoff)}</p>
                  </div>
                  <ChevronRight className="size-4 text-ink-3" />
                </Link>
              );
            })}
          </div>
        </>
      )}

      {games.length > 0 && (
        <>
          <Title>Saison · {rec.n} matchs</Title>
          <div className="grid grid-cols-3 gap-2 text-center">
            <Tile v={`${rec.won}`} l="victoires" color={ink} />
            <Tile v={`${rec.drawn}`} l="nuls" />
            <Tile v={`${rec.lost}`} l="défaites" />
            <Tile v={fr1.format(rec.goalsFor / rec.n)} l="buts marqués / match" />
            <Tile v={fr1.format(rec.goalsAgainst / rec.n)} l="buts encaissés / match" />
            <Tile v={`${rec.cleanSheets}`} l="sans encaisser" />
          </div>
          <dl className="mt-3 divide-y divide-line rounded-2xl border border-line bg-surface px-4 text-sm">
            <Row k="À domicile" v={`${rec.home.won}V ${rec.home.drawn}N ${rec.home.lost}D`} />
            <Row k="À l'extérieur" v={`${rec.away.won}V ${rec.away.drawn}N ${rec.away.lost}D`} />
            <Row k="Plus de 2,5 buts" v={`${rec.over25} sur ${rec.n} · ${pct(rec.over25, rec.n)}`} />
            <Row k="Les deux marquent" v={`${rec.btts} sur ${rec.n} · ${pct(rec.btts, rec.n)}`} />
          </dl>

          <Title>Derniers matchs</Title>
          <div className="overflow-hidden rounded-2xl border border-line bg-surface">
            {[...games].reverse().slice(0, 10).map((g) => {
              const r = resultOf(g);
              return (
                <Link key={g.id} href={`/matches/${encodeURIComponent(g.id)}`} className="flex items-center gap-3 border-t border-line px-3.5 py-2.5 first:border-t-0 hover:bg-surface-2">
                  <i className={cn("grid size-[22px] shrink-0 place-items-center rounded-md text-[10px] font-bold not-italic text-bg", PILL[r])}>{r}</i>
                  <TeamCrest src={g.opponent.crestUrl} short={g.opponent.shortName} name={g.opponent.name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm"><span className="text-ink-3">{g.home ? "contre" : "à"}</span> {g.opponent.name}</p>
                    <p className="truncate text-[11px] text-ink-3">{g.competition.name} · {day.format(g.kickoff)}</p>
                  </div>
                  <span className="data shrink-0 rounded-md bg-surface-3 px-2 py-0.5 text-sm font-semibold">{g.gf}–{g.ga}</span>
                </Link>
              );
            })}
          </div>
        </>
      )}

      {scorers.length > 0 && (
        <>
          <Title>Buteurs et passeurs</Title>
          <div className="overflow-hidden rounded-2xl border border-line bg-surface">
            {scorers.map((s, i) => (
              <Link key={s.playerRef} href={`/classement/joueur/${encodeURIComponent(s.playerRef)}`} className="flex items-center gap-3 border-t border-line px-3.5 py-2.5 first:border-t-0 hover:bg-surface-2">
                <span className="data w-4 text-xs text-ink-3">{i + 1}</span>
                <PlayerPhoto src={photos.get(s.playerRef)} name={s.name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{s.name}</span>
                  <span className="block text-[11px] text-ink-3">{s.games} match{s.games > 1 ? "s" : ""}</span>
                </span>
                <span className="data text-right text-sm"><b style={{ color: ink }}>{s.goals}</b> <span className="text-[11px] text-ink-3">but{s.goals > 1 ? "s" : ""}</span></span>
                <span className="data w-[4.5rem] text-right text-sm text-ink-2">{s.assists} <span className="text-[11px] text-ink-3">passe{s.assists > 1 ? "s" : ""}</span></span>
              </Link>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-ink-3">Matchs dont la fiche détaillée existe.</p>
        </>
      )}
    </div>
  );
}

function Title({ children }: { children: React.ReactNode }) {
  return <p className="mb-2.5 mt-7 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-3">{children}</p>;
}

function Tile({ v, l, color }: { v: string; l: string; color?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-2 py-3">
      <p className="figure text-2xl font-bold" style={{ color }}>{v}</p>
      <p className="text-[11px] leading-tight text-ink-2">{l}</p>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <dt className="text-ink-2">{k}</dt>
      <dd className="data">{v}</dd>
    </div>
  );
}
