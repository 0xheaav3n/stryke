import Link from "next/link";
import { after } from "next/server";
import { ChevronDown, Compass, Sparkles } from "lucide-react";
import { TeamCrest } from "@/components/ui/team-crest";
import { PlayerPhoto } from "@/components/ui/player-photo";
import { AddPick } from "@/features/ai-room/add-pick";
import { Price } from "@/features/home/lab-advice";
import { cn } from "@/lib/cn";
import { playerBets, scorerLine } from "./player-bets";
import { whyPoints } from "@/features/ai-room/why-points";
import { WhyList } from "@/features/ai-room/why-list";
import { confidenceOf, gapText, marketGap, provisionalWhy, rankBets, verdictText, type VerdictBet } from "./match-verdict";
import { readable } from "./summary";
import { CONSULTANTS, labEngineFor, labForMatch } from "@/server/services/lab-advice";
import { dailyInfo } from "@/server/agents/orchestrator";
import { HISTORY_MATCHES } from "@/server/agents/calibration-history";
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

const form = (games: { gf: number; ga: number }[]) => games.slice(0, 5).reverse().map((g) => (g.gf > g.ga ? "V" : g.gf < g.ga ? "D" : "N") as "V" | "N" | "D");

/**
 * Avis du Lab en haut de l'Aperçu : un verdict en une phrase, pourquoi en 3 points, puis jusqu'à 3 paris du plus sûr
 * au plus risqué (ou « pas de pari »), et l'écart avec les bookmakers quand il est net. Avant le billet de midi, le
 * même moteur donne un avis provisoire.
 */
export async function LabAdviceCard({ match, home, away, ins, now }: Props) {
  const scheduled = match.status === "SCHEDULED";
  const [table, engine, daily] = await Promise.all([
    labForMatch(match.id, now).catch(() => null),
    scheduled ? labEngineFor(match.id, now.toISOString().slice(0, 13)).catch(() => null) : null,
    dailyInfo(now).catch(() => ({ held: false, debateId: null })),
  ]);
  const t = table?.match;
  const started = match.kickoff.getTime() <= now.getTime() || !scheduled;
  if (!t && !engine) return null;

  const names = { home: home.shortName.length > 3 ? home.shortName : home.name, away: away.shortName.length > 3 ? away.shortName : away.name };
  const players = scheduled ? playerBets(ins.players, 1) : [];
  const teamBets: VerdictBet[] = t
    ? rankBets([t.pick, ...(t.extras ?? []).map((x) => x.pick)].filter((b): b is NonNullable<typeof b> => !!b).map((b) => ({ label: b.label, market: b.market, selection: b.selection, p: b.p, odds: b.odds, ev: b.ev ?? 0, unpriced: b.unpriced })), players.length ? 2 : 3)
    : (engine?.bets ?? []).slice(0, players.length ? 2 : 3);
  const noBet = t ? !t.pick : !!engine?.noBet;
  const bets = noBet ? [] : teamBets;
  const outcome = engine?.market ?? engine?.lab ?? ins.scenario?.outcome ?? null;
  const verdict = outcome ? verdictText(outcome, names, bets, engine?.winOdds ?? { home: null, away: null }) : (t?.pick?.label ?? null);
  const why = t ? whyPoints(t) : provisionalWhy(names, { home: form(ins.home.games), away: form(ins.away.games) }, ins.scenario?.expectedGoals ?? null, bets[0] ?? null);
  const gap = marketGap(engine?.lab ?? null, engine?.market ?? null, names);
  const confiance = t ? t.confiance : bets[0] ? confidenceOf(bets[0]) : null;
  const badge = t ? null : daily.held || now.getUTCHours() < 11 ? "Provisoire · billet à 12 h" : "Provisoire";

  const shownPlayers = noBet ? [] : players;
  const photos = await knownPhotos(shownPlayers.map((p) => p.playerRef));
  const missing = shownPlayers.filter((p) => !photos.has(p.playerRef));
  if (missing.length) after(() => photosFor(missing.map((p) => ({ playerRef: p.playerRef, name: p.name, team: p.side === "home" ? home.name : away.name })), 2, 6000).catch(() => {}));
  const leg = (market: string, selection: string, odds: number, check?: boolean) => ({ matchId: match.id, matchLabel: match.label, competition: match.competition, market, selection, odds, check });
  const total = bets.length + shownPlayers.length;

  return (
    <section aria-labelledby="avis-lab-match" className="overflow-hidden rounded-3xl border border-accent/30 bg-[linear-gradient(180deg,color-mix(in_oklab,var(--color-accent)_8%,var(--color-surface)),var(--color-surface)_50%)]">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-4">
        <Sparkles className="size-3.5 text-accent" aria-hidden />
        <h2 id="avis-lab-match" className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent">Avis du Lab</h2>
        <span className="ml-auto flex gap-1.5">
          {badge && <span className="rounded-full border border-dashed border-warn/60 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-warn">{badge}</span>}
          {!badge && t && <span className="rounded-full bg-accent/15 px-2.5 py-0.5 text-[11px] font-semibold text-accent">Billet du jour</span>}
          {confiance && !noBet && <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-semibold", CONF[confiance])}>confiance {confiance}</span>}
        </span>
      </div>
      {verdict && <p className="px-4 pt-2 text-[20px] font-extrabold leading-[1.15] tracking-tight">{verdict}</p>}
      {noBet && <p className="px-4 pt-1.5 text-[13px] leading-snug text-ink-2">Aucune cote ne paie plus que le risque : mieux vaut passer.</p>}
      <WhyList points={why} className="space-y-1.5 px-4 pt-2.5" />

      {total > 0 && (
        <>
          <p className="mt-3 border-t border-line px-4 pt-3 text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-3">
            {total > 1 ? `${total} paris · du plus sûr au plus risqué` : "Le pari du Lab"}
          </p>
          <ol className="divide-y divide-line">
            {bets.map((b, i) => (
              <li key={b.market + b.selection} className="flex items-center gap-3 px-4 py-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-lg border border-line bg-surface-2 text-[11px] font-extrabold text-ink-2">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block line-clamp-2 text-[15px] font-semibold leading-tight">{b.label}</span>
                  <span className="block line-clamp-2 text-xs text-ink-3">
                    Lab {pc(b.p)} · confiance {confidenceOf(b)}
                  </span>
                </span>
                <Price odds={b.unpriced ? `≥ ${n2(b.odds)}` : n2(b.odds)} value={b.unpriced ? null : b.ev} />
                <AddPick disabled={started} leg={leg(b.market, b.selection, b.odds, b.unpriced)} />
              </li>
            ))}
            {shownPlayers.map((p, i) => {
              const club = p.side === "home" ? home : away;
              return (
                <li key={p.playerRef} className="flex items-center gap-3 px-4 py-3">
                  <span className="grid size-6 shrink-0 place-items-center rounded-lg border border-line bg-surface-2 text-[11px] font-extrabold text-ink-2">{bets.length + i + 1}</span>
                  <span className="relative shrink-0">
                    <PlayerPhoto src={photos.get(p.playerRef)} name={p.name} color={club.color} />
                    <TeamCrest src={club.crestUrl} short={club.shortName} name={club.name} size="xs" className="absolute -bottom-0.5 -right-1" />
                  </span>
                  <Link href={`/classement/joueur/${encodeURIComponent(p.playerRef)}`} className="min-w-0 flex-1">
                    <span className="block line-clamp-2 text-[15px] font-semibold leading-tight">{p.name} buteur</span>
                    <span className="block line-clamp-2 text-xs text-ink-3">
                      <span className="text-pos">✓</span> {scorerLine(p)}
                    </span>
                  </Link>
                  <Price odds={n2(p.odds)} value={p.value} />
                  <AddPick disabled={started} leg={leg("Buteur", p.name, p.odds)} />
                </li>
              );
            })}
          </ol>
        </>
      )}

      {gap && (
        <div className="mx-4 mb-3 mt-1 flex gap-2 rounded-2xl border border-[#6aa7ff]/35 bg-[#6aa7ff]/[0.07] px-3 py-2.5 text-[12.5px] leading-snug text-ink-2">
          <Compass className="mt-0.5 size-4 shrink-0 text-[#6aa7ff]" aria-hidden />
          <p>{gapText(gap)}</p>
        </div>
      )}

      {outcome && (
        <details className="group border-t border-line">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 text-[13px] text-ink-2">
            Probabilités {engine?.market ? "des bookmakers" : "du modèle"}
            <span className="ml-auto text-ink-3">
              {pc(outcome.home)} · {pc(outcome.draw)} · {pc(outcome.away)}
            </span>
            <ChevronDown className="size-4 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="grid grid-cols-3 gap-2 px-4 pb-3 text-center">
            {[
              { team: home, p: outcome.home, label: names.home, lab: engine?.lab?.home },
              { team: null, p: outcome.draw, label: "Nul", lab: engine?.lab?.draw },
              { team: away, p: outcome.away, label: names.away, lab: engine?.lab?.away },
            ].map((c) => (
              <div key={c.label} className="rounded-2xl border border-line bg-surface/70 px-2 py-2">
                <p className="flex items-center justify-center gap-1.5">
                  {c.team && <TeamCrest src={c.team.crestUrl} short={c.team.shortName} name={c.team.name} size="xs" />}
                  <b className="figure text-xl" style={c.team ? { color: readable(c.team.color) } : undefined}>
                    {pc(c.p)}
                  </b>
                </p>
                <p className="truncate text-[11px] text-ink-3">{c.label}</p>
                {engine?.market && c.lab != null && <p className="text-[10.5px] text-ink-3">modèle {pc(c.lab)}</p>}
              </div>
            ))}
          </div>
        </details>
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
        Cote : la meilleure relevée chez les bookmakers ; « ≥ » : cote minimale à obtenir. « +11 % » : la cote paie 11 % de plus que le risque estimé par le Lab. Probabilités du modèle corrigées sur {Math.round(HISTORY_MATCHES / 1000)} 000 matchs passés.
      </p>
    </section>
  );
}
