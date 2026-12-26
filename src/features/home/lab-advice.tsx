import Link from "next/link";
import { ChevronRight, Sparkles } from "lucide-react";
import { TeamCrest } from "@/components/ui/team-crest";
import { AddPick, type PickLeg } from "@/features/ai-room/add-pick";
import { AutoDaily } from "@/features/ai-room/auto-daily";
import { AddAllPicks } from "./add-all-picks";
import { AddCombo } from "@/features/ai-room/add-combo";
import { dailyCombos, type Combo } from "@/features/ai-room/combos";
import { cn } from "@/lib/cn";
import { db } from "@/server/db";
import { getLabToday } from "@/server/services/lab-advice";
import { labPicksFor } from "@/server/services/lab-picks";
import { PickPrice } from "@/features/matches/lab-advice-card";
import type { LabPick } from "@/server/agents/lab-picks";
import type { TableMatch } from "@/server/agents/analyst-report";

const HM = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const n2 = (x: number) => x.toFixed(2).replace(".", ",");
const pct = (x: number) => `${x > 0 ? "+" : ""}${Math.round(x * 100)} %`;

type Crests = Map<string, { home: Team; away: Team }>;
type Team = { name: string; shortName: string; crestUrl: string | null };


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
        {lab.state === "ready" && <span className="ml-auto text-xs text-ink-3">{lab.matches.length} matchs</span>}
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

  const ids = lab.matches.map((m) => m.matchId);
  const rows = await db.match.findMany({ where: { id: { in: ids } }, select: { id: true, homeTeam: { select: { name: true, shortName: true, crestUrl: true } }, awayTeam: { select: { name: true, shortName: true, crestUrl: true } } } });
  const crests: Crests = new Map(rows.map((r) => [r.id, { home: r.homeTeam, away: r.awayTeam }]));
  // les pronos du Lab, match par match (à venir d'abord, 16 au plus)
  const hour = now.toISOString().slice(0, 13);
  const order = lab.matches.slice().sort((a, b) => Number(new Date(a.kickoff).getTime() <= t) - Number(new Date(b.kickoff).getTime() <= t) || a.kickoff.localeCompare(b.kickoff)).slice(0, 16);
  const all = (await Promise.all(order.map((m) => labPicksFor(m.matchId, hour).then((r) => (r ? r.picks.map((p) => ({ p, m })) : [])).catch(() => [])))).flat();
  const safe = all.filter((x) => x.p.kind === "sûr").sort((a, b) => b.p.p - a.p.p);
  const firstSafe = safe.filter((x, i) => safe.findIndex((y) => y.m.matchId === x.m.matchId) === i);
  const topSafe = firstSafe.slice(0, 5);
  const surprises = all
    .filter((x) => x.p.kind === "surprise")
    .sort((a, b) => Math.max(0, b.p.value ?? 0) - Math.max(0, a.p.value ?? 0) || b.p.p - a.p.p)
    .slice(0, 3);
  const players = all
    .filter((x) => x.p.kind === "joueur")
    .sort((a, b) => Math.max(0, b.p.value ?? 0) - Math.max(0, a.p.value ?? 0) || b.p.p - a.p.p)
    .slice(0, 2);
  const others = firstSafe.slice(5);
  const playable = topSafe.filter((x) => new Date(x.m.kickoff).getTime() > t);
  const block = (title: string, list: Item[]) =>
    list.length > 0 && (
      <>
        <p className="border-t border-line px-4 pb-1 pt-3 text-[11px] font-bold uppercase tracking-[0.14em] text-accent">✦ {title}</p>
        <ul className="divide-y divide-line">
          {list.map((x) => (
            <LabPickRow key={x.m.matchId + x.p.market + x.p.selection} x={x} crests={crests} now={t} />
          ))}
        </ul>
      </>
    );

  return shell(
    <>
      <p className="px-4 pb-2 text-[13px] leading-snug text-ink-2">
        {all.length
          ? `${topSafe.length} pronos sûrs et ${surprises.length} belles surprises sur les ${lab.matches.length} matchs du jour. « Valeur » : la cote paie plus que la chance du Lab ; « ≥ » : cote minimale à trouver.`
          : "Pas assez de données sur les matchs du jour pour un prono."}
      </p>
      {block("Pronos sûrs", topSafe)}
      {block("Belles surprises", surprises)}
      {block("Joueurs", players)}
      <CombosBlock combos={dailyCombos(lab.matches, now)} />
      {playable.length > 1 && (
        <div className="border-t border-line px-4 py-3">
          <AddAllPicks legs={playable.map((x) => pickLeg(x))} />
        </div>
      )}
      {others.length > 0 && (
        <details className="group border-t border-line">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-sm font-medium text-ink-2">
            Les autres matchs <span className="text-ink-3">({others.length})</span>
            <ChevronRight className="ml-auto size-4 text-ink-3 transition-transform group-open:rotate-90" aria-hidden />
          </summary>
          <ul className="divide-y divide-line border-t border-line">
            {others.map((x) => (
              <LabPickRow key={x.m.matchId} x={x} crests={crests} now={t} />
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

type Item = { p: LabPick; m: TableMatch };
const pickLeg = (x: Item): PickLeg => ({ matchId: x.m.matchId, matchLabel: x.m.label, competition: x.m.competition, market: x.p.market, selection: x.p.selection, odds: x.p.odds ?? x.p.minOdds, check: !x.p.odds });

/** Un prono du Lab sur l'accueil : logos, pari, match, heure et chance du Lab, cote, ajout. */
function LabPickRow({ x, crests, now }: { x: Item; crests: Crests; now: number }) {
  const { p, m } = x;
  const teams = crests.get(m.matchId) ?? { home: { ...m.home, crestUrl: m.home.crest }, away: { ...m.away, crestUrl: m.away.crest } };
  const started = new Date(m.kickoff).getTime() <= now;
  return (
    <li className={cn("flex items-center gap-3 px-4 py-3", started && "opacity-55")}>
      <CrestPair home={teams.home} away={teams.away} />
      <Link href={`/matches/${encodeURIComponent(m.matchId)}`} className="min-w-0 flex-1">
        <span className="block line-clamp-2 text-[15px] font-semibold leading-tight">{p.label}</span>
        <span className="block truncate text-xs text-ink-3">
          {HM.format(new Date(m.kickoff))} · Lab {Math.round(p.p * 100)}&nbsp;% · {m.label}
        </span>
      </Link>
      <PickPrice p={p} />
      <AddPick disabled={started} leg={pickLeg(x)} />
    </li>
  );
}
