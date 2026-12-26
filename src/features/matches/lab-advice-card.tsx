import Link from "next/link";
import { after } from "next/server";
import { ChevronDown, Sparkles } from "lucide-react";
import { TeamCrest } from "@/components/ui/team-crest";
import { PlayerPhoto } from "@/components/ui/player-photo";
import { AddPick } from "@/features/ai-room/add-pick";
import { cn } from "@/lib/cn";
import { readable } from "./summary";
import { CONSULTANTS, labForMatch } from "@/server/services/lab-advice";
import { labPicksFor, type MatchPicks } from "@/server/services/lab-picks";
import type { LabPick, PickKind } from "@/server/agents/lab-picks";
import { dailyInfo } from "@/server/agents/orchestrator";
import { HISTORY_MATCHES } from "@/server/agents/calibration-history";
import { knownPhotos, photosFor } from "@/server/services/player-photos";

type Team = { name: string; shortName: string; crestUrl: string | null; color: string };
const n2 = (x: number) => x.toFixed(2).replace(".", ",");
const pc = (p: number) => `${Math.round(p * 100)}\u00a0%`;

export const KIND: Record<PickKind, { label: string; cls: string }> = {
  sûr: { label: "Prono sûr", cls: "bg-pos/15 text-pos" },
  surprise: { label: "Belle surprise", cls: "bg-accent/15 text-accent" },
  joueur: { label: "Joueur", cls: "bg-[#6aa7ff]/15 text-[#8db9ff]" },
};

interface Props {
  match: { id: string; label: string; competition: string; kickoff: Date; status: string };
  home: Team;
  away: Team;
  now: Date;
}

/** Cote d'un prono : la cote relevée (et la valeur si elle paie plus que la chance du Lab), sinon la cote minimale. */
export function PickPrice({ p }: { p: LabPick }) {
  return (
    <span className="flex shrink-0 flex-col items-end gap-1">
      <span className="data shrink-0 rounded-xl border border-line bg-surface-2 px-2 py-1 text-sm font-semibold">{p.odds ? n2(p.odds) : `≥ ${n2(p.minOdds)}`}</span>
      {p.odds && p.value != null && p.value >= 0.03 ? (
        <span className="rounded-md bg-accent px-1.5 py-0.5 text-[10px] font-bold text-bg">valeur +{Math.round(p.value * 100)}&nbsp;%</span>
      ) : (
        !p.odds && <span className="text-[10px] text-ink-3">à vérifier</span>
      )}
    </span>
  );
}

/** Deuxième phrase du verdict : l'avis des bookmakers sur le favori quand il diffère, sinon les buts attendus. */
function subline(r: MatchPicks, names: { home: string; away: string }) {
  const lab = r.lab, mk = r.market;
  if (lab && mk) {
    const side = mk.home >= mk.away ? "home" : "away";
    if (Math.abs(lab[side] - mk[side]) >= 0.04) return `Les bookmakers voient ${names[side]} gagner à ${pc(mk[side])}, le Lab à ${pc(lab[side])}.`;
  }
  const x = (v: number) => v.toFixed(1).replace(".", ",");
  return `Buts attendus par le Lab : ${names.home} ${x(r.xg.home)} · ${names.away} ${x(r.xg.away)}.`;
}

/**
 * Avis du Lab en haut de l'Aperçu : le Lab tranche. Un prono sûr, une belle surprise et un pari joueur, calculés sans
 * les cotes (modèle de buts calibré et séries des 10 derniers matchs) ; les cotes servent ensuite à repérer la valeur.
 */
export async function LabAdviceCard({ match, home, away, now }: Props) {
  const [table, r, daily] = await Promise.all([
    labForMatch(match.id, now).catch(() => null),
    labPicksFor(match.id, now.toISOString().slice(0, 13)).catch(() => null),
    dailyInfo(now).catch(() => ({ held: false, debateId: null })),
  ]);
  if (!r) return null;
  const t = table?.match;
  const started = match.kickoff.getTime() <= now.getTime() || match.status !== "SCHEDULED";
  const names = { home: home.shortName.length > 3 ? home.shortName : home.name, away: away.shortName.length > 3 ? away.shortName : away.name };
  const badge = t ? null : daily.held || now.getUTCHours() < 11 ? "Provisoire · billet à 12 h" : null;

  const refs = r.picks.flatMap((p) => (p.player ? [p.player] : []));
  const photos = await knownPhotos(refs.map((p) => p.ref));
  const missing = refs.filter((p) => !photos.has(p.ref));
  if (missing.length) after(() => photosFor(missing.map((p) => ({ playerRef: p.ref, name: p.name, team: p.side === "home" ? home.name : away.name })), 2, 6000).catch(() => {}));
  const leg = (p: LabPick) => ({ matchId: match.id, matchLabel: match.label, competition: match.competition, market: p.market, selection: p.selection, odds: p.odds ?? p.minOdds, check: !p.odds });
  const outcome = r.market ?? r.lab;

  return (
    <section aria-labelledby="avis-lab-match" className="overflow-hidden rounded-3xl border border-accent/30 bg-[linear-gradient(180deg,color-mix(in_oklab,var(--color-accent)_8%,var(--color-surface)),var(--color-surface)_50%)]">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-4">
        <Sparkles className="size-3.5 text-accent" aria-hidden />
        <h2 id="avis-lab-match" className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent">Avis du Lab</h2>
        <span className="ml-auto">
          {badge && <span className="rounded-full border border-dashed border-warn/60 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-warn">{badge}</span>}
          {t && <span className="rounded-full bg-accent/15 px-2.5 py-0.5 text-[11px] font-semibold text-accent">Billet du jour</span>}
        </span>
      </div>
      <p className="px-4 pt-2 text-[20px] font-extrabold leading-[1.15] tracking-tight">{r.verdict}</p>
      <p className="px-4 pt-1.5 text-[13px] leading-snug text-ink-2">{subline(r, names)}</p>

      <ol className="mt-3 divide-y divide-line border-t border-line">
        {r.picks.map((p) => {
          const club = p.player ? (p.player.side === "home" ? home : away) : null;
          const title = (
            <>
              <span className="block line-clamp-2 text-[15px] font-semibold leading-tight">{p.label}</span>
              {p.series && <span className="mt-0.5 block line-clamp-2 text-xs text-ink-3">{p.series.text}</span>}
            </>
          );
          return (
            <li key={p.market + p.selection} className="px-4 py-3">
              <div className="mb-1.5 flex items-center">
                <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.08em]", KIND[p.kind].cls)}>{KIND[p.kind].label}</span>
                <span className="ml-auto text-[11px] text-ink-3">Lab {pc(p.p)}</span>
              </div>
              <div className="flex items-center gap-3">
                {p.player && club && (
                  <span className="relative shrink-0">
                    <PlayerPhoto src={photos.get(p.player.ref)} name={p.player.name} color={club.color} />
                    <TeamCrest src={club.crestUrl} short={club.shortName} name={club.name} size="xs" className="absolute -bottom-0.5 -right-1" />
                  </span>
                )}
                {p.player ? (
                  <Link href={`/classement/joueur/${encodeURIComponent(p.player.ref)}`} className="min-w-0 flex-1">
                    {title}
                  </Link>
                ) : (
                  <span className="min-w-0 flex-1">{title}</span>
                )}
                <PickPrice p={p} />
                <AddPick disabled={started} leg={leg(p)} />
              </div>
            </li>
          );
        })}
      </ol>

      {r.signals.length > 0 && (
        <details className="group border-t border-line">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 text-[13px] font-medium text-ink-2">
            Les signaux du match <span className="text-ink-3">({r.signals.length})</span>
            <ChevronDown className="ml-auto size-4 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <ul className="divide-y divide-line border-t border-line">
            {r.signals.map((s) => (
              <li key={s.label} className="flex items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold leading-tight">{s.label}</span>
                  <span className="block truncate text-[11.5px] text-ink-3">{s.text}</span>
                </span>
                <b className={cn("data text-sm", s.p >= 0.7 ? "text-pos" : s.p >= 0.55 ? "text-accent" : "text-ink-2")}>{pc(s.p)}</b>
              </li>
            ))}
          </ul>
        </details>
      )}

      {outcome && (
        <details className="group border-t border-line">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 text-[13px] text-ink-2">
            Probabilités {r.market ? "des bookmakers" : "du Lab"}
            <span className="ml-auto text-ink-3">
              {pc(outcome.home)} · {pc(outcome.draw)} · {pc(outcome.away)}
            </span>
            <ChevronDown className="size-4 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="grid grid-cols-3 gap-2 px-4 pb-3 text-center">
            {[
              { team: home, p: outcome.home, label: names.home, lab: r.lab?.home },
              { team: null, p: outcome.draw, label: "Nul", lab: r.lab?.draw },
              { team: away, p: outcome.away, label: names.away, lab: r.lab?.away },
            ].map((c) => (
              <div key={c.label} className="rounded-2xl border border-line bg-surface/70 px-2 py-2">
                <p className="flex items-center justify-center gap-1.5">
                  {c.team && <TeamCrest src={c.team.crestUrl} short={c.team.shortName} name={c.team.name} size="xs" />}
                  <b className="figure text-xl" style={c.team ? { color: readable(c.team.color) } : undefined}>
                    {pc(c.p)}
                  </b>
                </p>
                <p className="truncate text-[11px] text-ink-3">{c.label}</p>
                {r.market && c.lab != null && <p className="text-[10.5px] text-ink-3">Lab {pc(c.lab)}</p>}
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
        Probabilités du Lab : forme, buts, tirs cadrés et joueurs, corrigées sur {Math.round(HISTORY_MATCHES / 1000)}&nbsp;000 matchs passés. Les cotes n&apos;entrent pas dans le calcul. « Valeur » : la cote paie plus que la chance du Lab ; « ≥ » : cote minimale à trouver chez ton bookmaker.
      </p>
    </section>
  );
}
