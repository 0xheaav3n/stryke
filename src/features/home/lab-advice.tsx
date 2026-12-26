import { Suspense } from "react";
import Link from "next/link";
import { after } from "next/server";
import { ChevronRight, Sparkles } from "lucide-react";
import { TeamCrest } from "@/components/ui/team-crest";
import { PlayerPhoto } from "@/components/ui/player-photo";
import { AddPick, type PickLeg } from "@/features/ai-room/add-pick";
import { AutoDaily } from "@/features/ai-room/auto-daily";
import { splitBillet } from "@/features/ai-room/billet-select";
import { AddAllPicks } from "./add-all-picks";
import { AddCombo } from "@/features/ai-room/add-combo";
import { dailyCombos, type Combo } from "@/features/ai-room/combos";
import { whyPoints } from "@/features/ai-room/why-points";
import { WhyList } from "@/features/ai-room/why-list";
import { cn } from "@/lib/cn";
import { db } from "@/server/db";
import { getLabToday, labPlayerBets } from "@/server/services/lab-advice";
import { knownPhotos, photosFor } from "@/server/services/player-photos";
import type { ReportBet, TableMatch } from "@/server/agents/analyst-report";

const HM = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const n2 = (x: number) => x.toFixed(2).replace(".", ",");
const pct = (x: number) => `${x > 0 ? "+" : ""}${Math.round(x * 100)} %`;

type Crests = Map<string, { home: Team; away: Team }>;
type Team = { name: string; shortName: string; crestUrl: string | null };

const legOf = (m: TableMatch, b: ReportBet): PickLeg => ({ matchId: m.matchId, matchLabel: m.label, competition: m.competition, market: b.market, selection: b.selection, odds: b.odds, check: b.unpriced });

/** Logos des deux clubs, l'un sur l'autre. */
export function CrestPair({ home, away }: { home: Team; away: Team }) {
  return (
    <span className="relative block h-9 w-10 shrink-0" aria-hidden>
      <TeamCrest src={home.crestUrl} short={home.shortName} name={home.name} size="md" className="absolute left-0 top-0" />
      <TeamCrest src={away.crestUrl} short={away.shortName} name={away.name} size="md" className="absolute bottom-0 right-0" />
    </span>
  );
}

export function ValueTag({ v }: { v: number }) {
  return <span className="shrink-0 rounded-md bg-accent px-1.5 py-0.5 text-[10px] font-bold text-bg">{pct(v)}</span>;
}

export function OddsBox({ children }: { children: React.ReactNode }) {
  return <span className="data shrink-0 rounded-xl border border-line bg-surface-2 px-2 py-1 text-sm font-semibold">{children}</span>;
}

/** Cote, avec la valeur (« +11 % ») en dessous quand elle compte : la place reste au nom du pari. */
export function Price({ odds, value }: { odds: string; value: number | null }) {
  return (
    <span className="flex shrink-0 flex-col items-end gap-1">
      <OddsBox>{odds}</OddsBox>
      {value != null && value >= 0.02 && <ValueTag v={value} />}
    </span>
  );
}

/** Une ligne du billet : logos, pari, match et heure, valeur, cote, bouton d'ajout. */
function PickRow({ m, crests, now, why = false }: { m: TableMatch; crests: Crests; now: number; why?: boolean }) {
  const b = m.pick!;
  const teams = crests.get(m.matchId) ?? { home: { ...m.home, crestUrl: m.home.crest }, away: { ...m.away, crestUrl: m.away.crest } };
  const started = new Date(m.kickoff).getTime() <= now;
  return (
    <li className={cn("px-4 py-3", started && "opacity-55")}>
      <div className="flex items-center gap-3">
      <CrestPair home={teams.home} away={teams.away} />
      <Link href={`/matches/${encodeURIComponent(m.matchId)}`} className="min-w-0 flex-1">
        <span className="block line-clamp-2 text-[15px] font-semibold leading-tight">{b.label}</span>
        <span className="block truncate text-xs text-ink-3">
          {m.label} · {HM.format(new Date(m.kickoff))}
          {m.confiance === "forte" && <span className="text-pos"> · confiance forte</span>}
        </span>
      </Link>
      <Price odds={b.unpriced ? `≥ ${n2(b.odds)}` : n2(b.odds)} value={b.unpriced ? null : b.ev} />
      <AddPick disabled={started} leg={legOf(m, b)} />
      </div>
      {why && <WhyList points={whyPoints(m)} className="mt-2.5 space-y-1.5 rounded-2xl bg-surface-2/60 p-3" />}
    </li>
  );
}

/** Combinés du jour : un prudent et un audacieux, assemblés à partir du billet. */
function CombosBlock({ combos }: { combos: Combo[] }) {
  if (!combos.length) return null;
  return (
    <div className="border-t border-line">
      <p className="px-4 pt-3 text-[11px] font-bold uppercase tracking-[0.14em] text-ink-3">Combinés du jour</p>
      <ul className="divide-y divide-line">
        {combos.map((c) => (
          <li key={c.kind} className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <span className={cn("inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold", c.kind === "prudent" ? "bg-pos/15 text-pos" : "bg-warn/15 text-warn")}>{c.kind === "prudent" ? "Prudent" : "Audacieux"}</span>
              <p className="mt-1 text-[13px] font-medium leading-snug">{c.legs.map((l) => l.label).join(" · ")}</p>
              <p className="text-xs text-ink-3">
                Chance que tout passe : <b className="text-ink-2">{Math.round(c.p * 100)} %</b>
                {c.value >= 0.02 && <> · la cote paie <b className="text-accent">{Math.round(c.value * 100)} %</b> de plus</>}
                {c.kind === "audacieux" && " · petite mise"}
              </p>
            </div>
            <OddsBox>{n2(c.odds)}</OddsBox>
            <AddCombo odds={c.odds} legs={c.legs.map((l) => ({ matchId: l.matchId, matchLabel: l.matchLabel, competition: l.competition, market: l.market, selection: l.selection, odds: l.odds }))} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Avis du Lab sur l'accueil : le billet du jour en entier (les meilleurs paris, puis les autres matchs repliés), les
 * paris joueurs du Lab, et l'accès à la discussion des consultants. Le Lab tourne en arrière-plan.
 */
export async function LabAdviceCard({ now }: { now: Date }) {
  const lab = await getLabToday(now);
  const t = now.getTime();
  const shell = (body: React.ReactNode) => (
    <section aria-labelledby="avis-lab" className="overflow-hidden rounded-3xl border border-accent/30 bg-[linear-gradient(180deg,color-mix(in_oklab,var(--color-accent)_8%,var(--color-surface)),var(--color-surface)_45%)]">
      <div className="flex items-center gap-2 px-4 pb-1.5 pt-4">
        <Sparkles className="size-3.5 text-accent" aria-hidden />
        <h2 id="avis-lab" className="scroll-mt-24 text-[11px] font-bold uppercase tracking-[0.14em] text-accent">Avis du Lab · billet de midi</h2>
        {lab.state === "ready" && <span className="ml-auto text-xs text-ink-3">{lab.matches.filter((m) => m.pick).length} paris</span>}
      </div>
      {body}
      {lab.canAutoLaunch && (lab.state === "preparing" || lab.state === "failed") && (
        <div className="px-4 pb-3">
          <AutoDaily />
        </div>
      )}
    </section>
  );

  if (lab.state !== "ready") {
    const text = {
      held: "Le billet du jour se prépare : tous les matchs du jour passent devant les consultants. Il se dévoile à midi, une notification te prévient.",
      running: "Les consultants étudient les matchs du jour. Le billet s'affiche ici dès qu'il est prêt.",
      failed: `Le billet du jour n'a pas abouti${lab.error ? ` (${lab.error.replace(/\.$/, "")})` : ""}. Nouvel essai automatique dans 20 minutes.`,
      preparing: "Il se lance tout seul : chaque match à venir passe devant les consultants.",
    }[lab.state];
    return shell(
      <>
        {lab.state === "held" && <p className="px-4 text-xl font-semibold tracking-tight">Disponible à 12h</p>}
        <p className="px-4 pb-4 pt-1 text-sm leading-relaxed text-ink-2">{text}</p>
      </>,
    );
  }

  const { best, rest } = splitBillet(lab.matches);
  const withPick = (list: TableMatch[]) => list.filter((m) => m.pick);
  const ids = lab.matches.map((m) => m.matchId);
  const rows = await db.match.findMany({ where: { id: { in: ids } }, select: { id: true, homeTeam: { select: { name: true, shortName: true, crestUrl: true } }, awayTeam: { select: { name: true, shortName: true, crestUrl: true } } } });
  const crests: Crests = new Map(rows.map((r) => [r.id, { home: r.homeTeam, away: r.awayTeam }]));
  const playable = withPick(best).filter((m) => new Date(m.kickoff).getTime() > t);

  return shell(
    <>
      <p className="px-4 pb-2 text-[13px] leading-snug text-ink-2">
        {best.length ? `Les paris retenus après l'analyse des ${lab.matches.length} matchs du jour. « +11 % » : la cote paie 11 % de plus que le risque estimé.` : "Aucun pari assez sûr aujourd'hui. Tous les matchs restent consultables ci-dessous."}
      </p>
      {withPick(best).length > 0 && (
        <ul className="divide-y divide-line border-t border-line">
          {withPick(best).map((m, i) => (
            <PickRow key={m.ref} m={m} crests={crests} now={t} why={i === 0} />
          ))}
        </ul>
      )}
      <Suspense fallback={null}>
        <LabPlayerRows matches={withPick(best).slice(0, 5)} crests={crests} now={t} />
      </Suspense>
      <CombosBlock combos={dailyCombos(lab.matches, now)} />
      {playable.length > 1 && (
        <div className="border-t border-line px-4 py-3">
          <AddAllPicks legs={playable.map((m) => legOf(m, m.pick!))} />
        </div>
      )}
      {withPick(rest).length > 0 && (
        <details className="group border-t border-line">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-sm font-medium text-ink-2">
            Les autres matchs <span className="text-ink-3">({withPick(rest).length})</span>
            <ChevronRight className="ml-auto size-4 text-ink-3 transition-transform group-open:rotate-90" aria-hidden />
          </summary>
          <ul className="divide-y divide-line border-t border-line">
            {withPick(rest).map((m) => (
              <PickRow key={m.ref} m={m} crests={crests} now={t} />
            ))}
          </ul>
        </details>
      )}
      <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-[13px]">
        <Link href="/lab?table=1" className="inline-flex min-h-10 items-center gap-1 font-medium text-ink-2 hover:text-ink">
          Ce qu&apos;en disent les consultants <ChevronRight className="size-4" aria-hidden />
        </Link>
        <Link href="/lab" className="inline-flex min-h-10 items-center text-ink-3 hover:text-ink">Tout le Lab</Link>
      </div>
    </>,
  );
}

/** Paris joueurs du Lab sur les matchs du billet (photo du joueur, logo de son club). */
async function LabPlayerRows({ matches, crests, now }: { matches: TableMatch[]; crests: Crests; now: number }) {
  const lists = await Promise.all(matches.map((m) => labPlayerBets(m.matchId).then((bets) => bets.map((b) => ({ ...b, m }))).catch(() => [])));
  const bets = lists
    .flat()
    .sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || b.p - a.p)
    .slice(0, 2);
  if (!bets.length) return null;
  const photos = await knownPhotos(bets.map((b) => b.playerRef));
  const missing = bets.filter((b) => !photos.has(b.playerRef));
  if (missing.length) after(() => photosFor(missing.map((b) => ({ playerRef: b.playerRef, name: b.name, team: b.side === "home" ? b.m.home.name : b.m.away.name })), 2, 6000).catch(() => {}));
  return (
    <ul className="divide-y divide-line border-t border-line">
      {bets.map((b) => {
        const teams = crests.get(b.m.matchId);
        const club = teams ? (b.side === "home" ? teams.home : teams.away) : null;
        const started = new Date(b.m.kickoff).getTime() <= now;
        return (
          <li key={`${b.m.matchId}-${b.playerRef}`} className={cn("flex items-center gap-3 px-4 py-3", started && "opacity-55")}>
            <span className="relative shrink-0">
              <PlayerPhoto src={photos.get(b.playerRef)} name={b.name} />
              {club && <TeamCrest src={club.crestUrl} short={club.shortName} name={club.name} size="xs" className="absolute -bottom-0.5 -right-1" />}
            </span>
            <Link href={`/classement/joueur/${encodeURIComponent(b.playerRef)}`} className="min-w-0 flex-1">
              <span className="block line-clamp-2 text-[15px] font-semibold leading-tight">{b.name} buteur</span>
              <span className="block truncate text-xs text-ink-3">
                {b.m.label} · pari joueur · Lab {Math.round(b.p * 100)} %{b.odds ? "" : ` · cote juste ${n2(b.fair)}`}
              </span>
            </Link>
            <Price odds={b.odds ? n2(b.odds) : `≥ ${n2(b.fair)}`} value={b.value} />
            <AddPick disabled={started} leg={{ matchId: b.m.matchId, matchLabel: b.m.label, competition: b.m.competition, market: "Buteur", selection: b.name, odds: b.odds ?? b.fair, check: !b.odds }} />
          </li>
        );
      })}
    </ul>
  );
}
