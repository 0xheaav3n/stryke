import { Card } from "@/components/ui/card";
import { TeamCrest } from "@/components/ui/team-crest";
import { cn } from "@/lib/cn";
import type { MatchInsights } from "@/server/services/match-insights";

type Team = { name: string; shortName: string; crestUrl: string | null };
const pc = (p: number) => `${Math.round(p * 100)} %`;

/** Scénario du match : 1N2 en une barre, puis les trois scores les plus probables. */
export function ScenarioCard({ s, home, away, colors }: { s: NonNullable<MatchInsights["scenario"]>; home: Team; away: Team; colors: { home: string; away: string } }) {
  const o = s.outcome;
  const best = Math.max(...s.scores.map((x) => x.p), 0.0001);
  return (
    <Card className="px-4 py-4 sm:px-5">
      <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-ink-3">Scénario du match</p>
      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="flex items-center gap-2">
          <TeamCrest src={home.crestUrl} short={home.shortName} name={home.name} size="md" />
          <b className="figure text-2xl">{pc(o.home)}</b>
        </span>
        <span className="text-center">
          <b className="figure block text-lg text-ink-2">{pc(o.draw)}</b>
          <span className="block text-[10px] text-ink-3">nul</span>
        </span>
        <span className="flex items-center gap-2">
          <b className="figure text-2xl">{pc(o.away)}</b>
          <TeamCrest src={away.crestUrl} short={away.shortName} name={away.name} size="md" />
        </span>
      </div>
      <div className="mt-3 flex h-2 gap-1" aria-hidden>
        <i className="block rounded-full" style={{ flex: o.home, background: colors.home }} />
        <i className="block rounded-full bg-surface-3" style={{ flex: o.draw }} />
        <i className="block rounded-full" style={{ flex: o.away, background: colors.away }} />
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-ink-3">
        <span className="truncate">{home.name}</span>
        <span className="truncate">{away.name}</span>
      </div>
      {s.scores.length > 0 && (
        <div className="mt-4 grid grid-cols-3 divide-x divide-line border-t border-line pt-3">
          {s.scores.map((x, i) => (
            <div key={`${x.home}-${x.away}`} className="px-2 text-center">
              <p className="text-[10px] text-ink-3">Score n°{i + 1}</p>
              <p className="figure mt-0.5 text-xl">
                {x.home}
                <span className="mx-1 text-ink-3">–</span>
                {x.away}
              </p>
              <div className="mx-auto mt-1.5 h-1 w-full max-w-24 rounded-full bg-surface-3">
                <div className={cn("h-full rounded-full", i === 0 ? "bg-accent" : "bg-ink-3")} style={{ width: `${(x.p / best) * 100}%` }} />
              </div>
              <p className="data mt-1 text-[11px] text-ink-2">{pc(x.p)}</p>
            </div>
          ))}
        </div>
      )}
      {(s.over25 !== null || s.btts !== null) && (
        <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
          {s.over25 !== null && <span className="rounded-full bg-surface-2 px-2.5 py-1 text-ink-2">Plus de 2,5 buts <b className="data text-ink">{pc(s.over25)}</b></span>}
          {s.btts !== null && <span className="rounded-full bg-surface-2 px-2.5 py-1 text-ink-2">Les deux marquent <b className="data text-ink">{pc(s.btts)}</b></span>}
          {s.expectedGoals && (
            <span className="rounded-full bg-surface-2 px-2.5 py-1 text-ink-2">
              Buts attendus <b className="data text-ink">{s.expectedGoals.home.toFixed(1).replace(".", ",")} – {s.expectedGoals.away.toFixed(1).replace(".", ",")}</b>
            </span>
          )}
        </div>
      )}
      <p className="mt-3 text-[10px] leading-relaxed text-ink-3">
        {s.source === "marché" ? "Victoire, nul, défaite : cotes moyennes des bookmakers, marge retirée." : "Victoire, nul, défaite : modèle de buts du Lab (pas encore de cotes)."} Scores : modèle de buts du Lab (forces d&apos;attaque et de défense de la saison, tirs cadrés compris).
      </p>
    </Card>
  );
}

