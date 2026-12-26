import Link from "next/link";
import { notFound } from "next/navigation";
import { after, connection } from "next/server";
import { ChevronRight, ArrowLeftRight } from "lucide-react";
import { BackButton } from "@/components/layout/back-button";
import { Skeleton } from "@/components/ui/skeleton";
import { TeamCrest } from "@/components/ui/team-crest";
import { Reveal } from "@/components/ui/reveal";
import { cn } from "@/lib/cn";
import { POSITION } from "@/features/players/logic";
import { readable } from "@/features/matches/summary";
import { getPlayerPage } from "@/server/services/players";
import { teamColors } from "@/server/services/team-colors";
import { knownPhotos, photosFor } from "@/server/services/player-photos";
import { PlayerPhoto } from "@/components/ui/player-photo";

export const metadata = { title: "Joueur" };

type Params = Promise<{ ref: string }>;
type SP = Promise<Record<string, string | string[] | undefined>>;

export default function PlayerPage({ params, searchParams }: { params: Params; searchParams: SP }) {
  return (
    <Reveal fallback={<div className="space-y-3"><Skeleton className="h-40" /><Skeleton className="h-64" /></div>}>
      <PlayerContent params={params} searchParams={searchParams} />
    </Reveal>
  );
}

const day = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "Europe/Paris" });
const dayTime = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const fr1 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const pct = (p: number) => `${Math.round(p * 100)} %`;

async function PlayerContent({ params, searchParams }: { params: Params; searchParams: SP }) {
  await connection();
  const [{ ref }, sp] = await Promise.all([params, searchParams]);
  const p = await getPlayerPage(decodeURIComponent(ref), new Date());
  if (!p) notFound();
  const colors = p.team ? await teamColors([{ id: p.team.id, crestUrl: p.team.crestUrl, colors: p.team.colors }]).catch(() => ({}) as Record<string, string[]>) : {};
  const color = (p.team && (colors as Record<string, string[]>)[p.team.id]?.[0]) || "#c5f368";
  const ink = readable(color);
  const wanted = { playerRef: p.playerRef, name: p.name, team: p.team?.name ?? null };
  const photo = (await knownPhotos([p.playerRef])).get(p.playerRef);
  if (!photo) after(() => photosFor([wanted], 1, 8000).catch(() => {}));
  const s = p.season;
  const back = typeof sp.c === "string" ? `/joueurs?c=${encodeURIComponent(sp.c)}` : "/joueurs";
  const per = (v: number) => (s.played ? fr1.format(v / s.played) : "–");

  return (
    <div>
      <header className="relative -mx-4 -mt-5 overflow-hidden px-4 pb-6 pt-4 sm:mx-0 sm:mt-0 sm:rounded-3xl sm:border sm:border-line sm:px-6">
        <div aria-hidden className="absolute -left-20 -top-24 size-80 rounded-full opacity-40 blur-[80px]" style={{ background: color }} />
        <div className="relative">
          <BackButton fallback={back} label="Retour" className="size-10" />
          <div className="mt-4 flex items-center gap-4">
            <span className="relative shrink-0">
              <PlayerPhoto src={photo} name={p.name} size="xl" color={color} />
              {p.team && <TeamCrest src={p.team.crestUrl} short={p.team.shortName} name={p.team.name} size="sm" className="absolute -bottom-1 -right-1 drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)]" />}
            </span>
            <div className="min-w-0">
              <h1 className="text-[28px] font-semibold leading-[1.05] tracking-tight">{p.name}</h1>
              <p className="mt-1 text-sm text-ink-2">
                {[p.position ? POSITION[p.position] : null, p.number != null ? `n° ${p.number}` : null].filter(Boolean).join(" · ")}
              </p>
              {p.team && (
                <Link href={`/classement/club/${encodeURIComponent(p.team.id)}`} className="mt-1 inline-block text-sm font-medium hover:underline" style={{ color: ink }}>
                  {p.team.name} ›
                </Link>
              )}
              <Link href={`/joueurs/comparer?a=${encodeURIComponent(p.playerRef)}`} className="mt-2 flex w-fit min-h-9 items-center gap-1.5 rounded-full border border-line-strong px-3 text-[13px] font-semibold text-ink-2 hover:text-ink">
                <ArrowLeftRight className="size-3.5" aria-hidden /> Comparer
              </Link>
            </div>
          </div>
        </div>
      </header>

      {/* prochain match : chances du Lab */}
      {p.next && (
        <>
          <Title>Prochain match</Title>
          <Link href={`/matches/${encodeURIComponent(p.next.id)}`} className="block overflow-hidden rounded-2xl border border-line bg-surface hover:bg-surface-2">
            <div className="flex items-center gap-2 px-3.5 pt-3 text-[12px] text-ink-3">
              <span className="capitalize">{dayTime.format(p.next.kickoff)}</span>
              <span>·</span>
              <span className="truncate">{p.next.competition.name}</span>
              <ChevronRight className="ml-auto size-4" />
            </div>
            <div className="flex items-center gap-2.5 px-3.5 pb-3 pt-1.5 text-[15px]">
              <TeamCrest src={p.next.homeTeam.crestUrl} short={p.next.homeTeam.shortName} name={p.next.homeTeam.name} size="sm" />
              <span className="truncate">{p.next.homeTeam.name}</span>
              <span className="text-ink-3">–</span>
              <TeamCrest src={p.next.awayTeam.crestUrl} short={p.next.awayTeam.shortName} name={p.next.awayTeam.name} size="sm" />
              <span className="truncate">{p.next.awayTeam.name}</span>
            </div>
            {p.chances && (
              <div className="grid grid-cols-3 border-t border-line">
                {[
                  ["Buteur", p.chances.score, p.chances.odds.score],
                  ["Passeur", p.chances.assist, p.chances.odds.assist],
                  ["1+ tir cadré", p.chances.shotOnTarget, p.chances.odds.shotOnTarget],
                ].map(([label, prob, odds]) => (
                  <div key={label as string} className="border-l border-line px-2 py-3 text-center first:border-l-0">
                    <p className="figure text-xl font-bold" style={{ color: ink }}>{pct(prob as number)}</p>
                    <p className="text-[11px] text-ink-2">{label as string}</p>
                    <p className="data text-[11px] text-ink-3">cote juste {odds ? fr1.format(odds as number) : "–"}</p>
                  </div>
                ))}
              </div>
            )}
          </Link>
          {p.chances && (
            <p className="mt-2 text-[11px] text-ink-3">
              Modèle joueurs du Lab sur les 10 derniers matchs de son équipe, à contexte moyen ; chance de jouer {pct(p.chances.appear)}. Le match ouvert tient compte de l&apos;adversaire. Si la cote du bookmaker dépasse la cote juste, le pari a de la valeur.
            </p>
          )}
        </>
      )}

      <Title>Saison</Title>
      <div className="grid grid-cols-4 gap-2 text-center">
        <Tile v={String(s.played)} l="Matchs" />
        <Tile v={String(s.goals)} l="Buts" color={ink} />
        <Tile v={String(s.assists)} l="Passes décisives" color={ink} />
        <Tile v={String(s.shotsOnTarget)} l="Tirs cadrés" />
      </div>
      <dl className="mt-3 divide-y divide-line rounded-2xl border border-line bg-surface px-3.5 text-sm">
        <Row k="Titulaire" v={`${s.started} / ${s.played}`} />
        <Row k="Tirs (cadrés)" v={`${s.shots} (${s.shotsOnTarget}) · ${per(s.shots)} par match`} />
        <Row k="Buts + passes" v={`${s.goals + s.assists} · ${per(s.goals + s.assists)} par match`} />
        <Row k="Fautes subies" v={`${s.foulsSuffered} · ${per(s.foulsSuffered)} par match`} />
        <Row k="Fautes commises" v={`${s.foulsCommitted} · ${per(s.foulsCommitted)} par match`} />
        <Row k="Cartons" v={`${s.yellow} jaune${s.yellow > 1 ? "s" : ""}${s.red ? ` · ${s.red} rouge${s.red > 1 ? "s" : ""}` : ""}`} />
      </dl>
      {p.byCompetition.length > 1 && (
        <div className="mt-3 overflow-hidden rounded-2xl border border-line bg-surface">
          {p.byCompetition.map((c) => (
            <div key={c.id} className="flex items-center gap-3 border-t border-line px-3.5 py-2.5 text-sm first:border-t-0">
              <span className="min-w-0 flex-1 truncate text-ink-2">{c.name}</span>
              <span className="data text-ink-3">{c.played} match{c.played > 1 ? "s" : ""}</span>
              <span className="data w-14 text-right font-semibold">{c.goals} but{c.goals > 1 ? "s" : ""}</span>
              <span className="data w-[4.5rem] text-right text-ink-2">{c.assists} passe{c.assists > 1 ? "s" : ""}</span>
            </div>
          ))}
        </div>
      )}

      <Title>Paris joueur : réussite</Title>
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="grid grid-cols-[1fr_3.2rem_3.2rem_3.6rem] gap-1 px-3.5 py-2 text-[11px] text-ink-3">
          <span />
          <span className="text-center leading-tight">5 derniers</span>
          <span className="text-center leading-tight">10 derniers</span>
          <span className="text-center">Saison</span>
        </div>
        {p.props.map((r) => {
          const hot = r.last10.n >= 5 && r.last10.hits / r.last10.n >= 0.7;
          return (
            <div key={r.key} className="grid grid-cols-[1fr_3.2rem_3.2rem_3.6rem] items-center gap-1 border-t border-line px-3.5 py-2.5 text-sm">
              <span className="min-w-0">
                <span className={cn("block truncate", hot && "font-semibold")}>{r.label}</span>
                {r.streak >= 2 && <span className="block text-[11px] text-pos">{r.streak} matchs d&apos;affilée</span>}
              </span>
              <Cell {...r.last5} />
              <Cell {...r.last10} strong={hot} color={ink} />
              <Cell {...r.season} />
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-ink-3">Matchs où il a joué (titulaire ou entré), fiches détaillées seulement.</p>

      <Title>Derniers matchs</Title>
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        {p.games.map((g) => {
          const facts = [
            g.goals ? `${g.goals} but${g.goals > 1 ? "s" : ""}` : null,
            g.assists ? `${g.assists} passe${g.assists > 1 ? "s" : ""} décisive${g.assists > 1 ? "s" : ""}` : null,
            g.shots ? `${g.shots} tir${g.shots > 1 ? "s" : ""} (${g.shotsOnTarget} cadré${g.shotsOnTarget > 1 ? "s" : ""})` : "aucun tir",
            g.foulsSuffered ? `${g.foulsSuffered} faute${g.foulsSuffered > 1 ? "s" : ""} subie${g.foulsSuffered > 1 ? "s" : ""}` : null,
          ].filter(Boolean);
          return (
            <Link key={g.match.id} href={`/matches/${encodeURIComponent(g.match.id)}`} className="block border-t border-line px-3.5 py-2.5 first:border-t-0 hover:bg-surface-2">
              <span className="flex min-w-0 items-center gap-2 text-[14px]">
                <span className="data w-12 shrink-0 text-[11px] text-ink-3">{day.format(g.match.kickoff)}</span>
                <TeamCrest src={g.opponent.crestUrl} short={g.opponent.shortName} name={g.opponent.name} size="xs" />
                <span className="truncate">{g.home ? "" : "à "}{g.opponent.shortName.length > 3 ? g.opponent.shortName : g.opponent.name}</span>
                {g.gf != null && <span className="data shrink-0 text-ink-3">{g.gf}-{g.ga}</span>}
                <span className="ml-auto flex shrink-0 items-center gap-1.5">
                  {g.yellow > 0 && <i className="inline-block h-3.5 w-2.5 rounded-[2px] bg-warn" aria-label="Carton jaune" />}
                  {g.red > 0 && <i className="inline-block h-3.5 w-2.5 rounded-[2px] bg-neg" aria-label="Carton rouge" />}
                  {!g.starter && <span className="text-[10px] text-ink-3">entré</span>}
                </span>
              </span>
              <span className="mt-0.5 block pl-14 text-[12px] text-ink-2">
                {facts.map((f, i) => (
                  <span key={i} className={cn(i > 0 && "before:mx-1.5 before:text-ink-3 before:content-['·']", (f!.includes("but") || f!.includes("passe")) && "font-semibold")} style={f!.includes("but") ? { color: ink } : undefined}>
                    {f}
                  </span>
                ))}
              </span>
            </Link>
          );
        })}
      </div>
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

function Cell({ hits, n, strong, color }: { hits: number; n: number; strong?: boolean; color?: string }) {
  return (
    <span className={cn("data text-center", strong ? "font-semibold" : "text-ink-2")} style={strong ? { color } : undefined}>
      {n ? `${hits}/${n}` : "–"}
    </span>
  );
}
