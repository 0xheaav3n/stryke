import Link from "next/link";
import { after } from "next/server";
import { ChevronDown, Sparkles } from "lucide-react";
import { TeamCrest } from "@/components/ui/team-crest";
import { PlayerPhoto } from "@/components/ui/player-photo";
import { AddPick } from "@/features/ai-room/add-pick";
import { Price } from "@/features/home/lab-advice";
import { cn } from "@/lib/cn";
import { playerBets } from "./player-bets";
import { whyPoints } from "@/features/ai-room/why-points";
import { WhyList } from "@/features/ai-room/why-list";
import { readable } from "./summary";
import { CONSULTANTS, labForMatch } from "@/server/services/lab-advice";
import { knownPhotos, photosFor } from "@/server/services/player-photos";
import type { MatchInsights } from "@/server/services/match-insights";

type Team = { name: string; shortName: string; crestUrl: string | null; color: string };
const n2 = (x: number) => x.toFixed(2).replace(".", ",");
const pc = (p: number) => `${Math.round(p * 100)} %`;
const CONF = { forte: "bg-pos/15 text-pos", moyenne: "bg-accent/15 text-accent", faible: "bg-warn/15 text-warn" } as const;

interface Props {
  match: { id: string; label: string; competition: string; kickoff: Date; status: string };
  home: Team;
  away: Team;
  ins: MatchInsights;
  now: Date;
}

/**
 * Avis du Lab en haut de l'Aperçu : son pronostic et pourquoi, sa confiance, le 1N2, ses paris sur le match (dont les
 * paris joueurs), et ce qu'en disent les consultants (replié). Le Lab tourne en arrière-plan.
 */
export async function LabAdviceCard({ match, home, away, ins, now }: Props) {
  const table = await labForMatch(match.id, now).catch(() => null);
  const t = table?.match;
  const started = match.kickoff.getTime() <= now.getTime() || match.status !== "SCHEDULED";
  const oracle = t?.voices.find((v) => v.id === "CHAIRMAN")?.text ?? null;
  const fallback = ins.picks[0] ?? null;
  const headline = t?.pick?.label ?? fallback?.pick ?? null;
  const why = oracle ?? fallback?.why ?? null;
  const outcome = ins.scenario?.outcome ?? null;
  const players = match.status === "SCHEDULED" ? playerBets(ins.players) : [];
  if (!headline && !outcome && !players.length) return null;

  const photos = await knownPhotos(players.map((p) => p.playerRef));
  const missing = players.filter((p) => !photos.has(p.playerRef));
  if (missing.length) after(() => photosFor(missing.map((p) => ({ playerRef: p.playerRef, name: p.name, team: p.side === "home" ? home.name : away.name })), 2, 6000).catch(() => {}));

  const tableBets = t?.pick ? [t.pick, ...(t.extras ?? []).map((x) => x.pick)] : [];
  const leg = (market: string, selection: string, odds: number, check?: boolean) => ({ matchId: match.id, matchLabel: match.label, competition: match.competition, market, selection, odds, check });

  return (
    <section aria-labelledby="avis-lab-match" className="overflow-hidden rounded-3xl border border-accent/30 bg-[linear-gradient(180deg,color-mix(in_oklab,var(--color-accent)_8%,var(--color-surface)),var(--color-surface)_50%)]">
      <div className="flex items-center gap-2 px-4 pt-4">
        <Sparkles className="size-3.5 text-accent" aria-hidden />
        <h2 id="avis-lab-match" className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent">Avis du Lab</h2>
        {t && <span className={cn("ml-auto rounded-full px-2.5 py-0.5 text-[11px] font-semibold", CONF[t.confiance])}>confiance {t.confiance}</span>}
      </div>
      {headline && <p className="px-4 pt-1.5 text-[20px] font-bold leading-tight tracking-tight">{headline}</p>}
      {t ? (
        <WhyList points={whyPoints(t)} className="space-y-1.5 px-4 pt-2" />
      ) : (
        why && <p className="line-clamp-4 px-4 pt-1 text-[13px] leading-snug text-ink-2">{why}</p>
      )}

      {outcome && (
        <div className="grid grid-cols-3 gap-2 px-4 pt-3 text-center">
          {[
            { team: home, p: outcome.home, label: home.shortName.length > 3 ? home.shortName : home.name },
            { team: null, p: outcome.draw, label: "Nul" },
            { team: away, p: outcome.away, label: away.shortName.length > 3 ? away.shortName : away.name },
          ].map((c) => (
            <div key={c.label} className="rounded-2xl border border-line bg-surface/70 px-2 py-2">
              <p className="flex items-center justify-center gap-1.5">
                {c.team && <TeamCrest src={c.team.crestUrl} short={c.team.shortName} name={c.team.name} size="xs" />}
                <b className="figure text-xl" style={c.team ? { color: readable(c.team.color) } : undefined}>{pc(c.p)}</b>
              </p>
              <p className="truncate text-[11px] text-ink-3">{c.label}</p>
            </div>
          ))}
        </div>
      )}

      {(tableBets.length > 0 || (!t && ins.picks.length > 0) || players.length > 0) && (
        <ul className="mt-3 divide-y divide-line border-t border-line">
          {tableBets.map((b) => (
            <li key={b.ref} className="flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block line-clamp-2 text-[15px] font-semibold leading-tight">{b.label}</span>
                <span className="block truncate text-xs text-ink-3">Lab {pc(b.p)} · cote juste {n2(1 / b.p)}</span>
              </span>
              <Price odds={b.unpriced ? `≥ ${n2(b.odds)}` : n2(b.odds)} value={b.unpriced ? null : b.ev} />
              <AddPick disabled={started} leg={leg(b.market, b.selection, b.odds, b.unpriced)} />
            </li>
          ))}
          {!t &&
            ins.picks.slice(0, 3).map((p) => (
              <li key={p.pick + p.at.toISOString()} className="flex items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block line-clamp-2 text-[15px] font-semibold leading-tight">{p.pick}</span>
                  <span className="block truncate text-xs text-ink-3">
                    {p.probability != null ? `Lab ${pc(p.probability)} · cote juste ${n2(1 / p.probability)}` : "sélection du Lab"}
                    {p.result && <b className={p.result === "WON" ? "text-pos" : "text-neg"}> · {p.result === "WON" ? "passé" : "pas passé"}</b>}
                  </span>
                </span>
                <Price odds={n2(p.odds)} value={p.probability != null ? p.probability * p.odds - 1 : null} />
              </li>
            ))}
          {players.map((p) => {
            const club = p.side === "home" ? home : away;
            return (
              <li key={p.playerRef} className="flex items-center gap-3 px-4 py-3">
                <span className="relative shrink-0">
                  <PlayerPhoto src={photos.get(p.playerRef)} name={p.name} color={club.color} />
                  <TeamCrest src={club.crestUrl} short={club.shortName} name={club.name} size="xs" className="absolute -bottom-0.5 -right-1" />
                </span>
                <Link href={`/classement/joueur/${encodeURIComponent(p.playerRef)}`} className="min-w-0 flex-1">
                  <span className="block line-clamp-2 text-[15px] font-semibold leading-tight">{p.name} buteur</span>
                  <span className="block truncate text-xs text-ink-3">pari joueur · Lab {pc(p.p)} · cote juste {n2(p.fair)}</span>
                </Link>
                <Price odds={p.odds ? n2(p.odds) : `≥ ${n2(p.fair)}`} value={p.value} />
                <AddPick disabled={started} leg={leg("Buteur", p.name, p.odds ?? p.fair, !p.odds)} />
              </li>
            );
          })}
        </ul>
      )}

      {t && t.voices.length > 0 && (
        <details className="group border-t border-line">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-center gap-1.5 px-4 text-[13px] font-medium text-ink-2">
            Ce qu&apos;en disent les consultants ({t.voices.length})
            <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <ul className="space-y-3 px-4 pb-4">
            {t.voices.map((v) => {
              const c = CONSULTANTS[v.id];
              return (
                <li key={v.id} className="text-[13px] leading-snug">
                  <b style={{ color: c?.accent }}>{c?.name ?? v.id}</b>
                  <span className="text-ink-2"> · {v.text}</span>
                </li>
              );
            })}
          </ul>
        </details>
      )}
      <p className="border-t border-line px-4 py-2.5 text-[11px] leading-snug text-ink-3">
        Cote : la meilleure relevée chez les bookmakers ; « ≥ » : cote minimale à obtenir. « +11 % » : la cote paie 11 % de plus que le risque estimé par le Lab.
      </p>
    </section>
  );
}
