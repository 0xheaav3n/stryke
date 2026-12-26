import Link from "next/link";
import { TeamCrest } from "@/components/ui/team-crest";
import { cn } from "@/lib/cn";
import { LIVE_LABEL, type LiveState } from "@/features/bankroll/live-progress";
import type { LiveBet } from "@/server/services/live-bets";
import { LiveTick } from "./live-tick";

const n2 = (x: number) => x.toFixed(2).replace(".", ",");
const TONE: Record<LiveState, { tag: string; bar: string }> = {
  won: { tag: "bg-pos/15 text-pos", bar: "bg-pos" },
  winning: { tag: "bg-pos/15 text-pos", bar: "bg-pos" },
  losing: { tag: "bg-warn/15 text-warn", bar: "bg-warn" },
  lost: { tag: "bg-neg/15 text-neg", bar: "bg-neg" },
  unknown: { tag: "bg-surface-2 text-ink-2", bar: "bg-ink-3" },
};

/** Mes paris en cours pendant les matchs : score, minute, et pari en bonne voie, à suivre, gagné ou perdu. */
export function LiveBetsCard({ bets }: { bets: LiveBet[] }) {
  if (!bets.length) return null;
  return (
    <section aria-labelledby="paris-direct" className="overflow-hidden rounded-3xl border border-line bg-surface">
      <LiveTick seconds={60} />
      <div className="flex items-center gap-2 px-4 pb-2 pt-3.5">
        <span className="size-2 animate-pulse rounded-full bg-neg" aria-hidden />
        <h2 id="paris-direct" className="text-[11px] font-bold uppercase tracking-[0.14em] text-neg">En direct</h2>
        <span className="ml-auto text-xs text-ink-3">Mes paris en cours</span>
      </div>
      <ul className="divide-y divide-line border-t border-line">
        {bets.map((b) => {
          const open = b.legs.filter((l) => l.need != null && l.need > 0);
          const need = open.length === 1 && b.legs.every((l) => l.status !== "PENDING" || l === open[0] || l.live?.state === "won") ? open[0]!.need : null;
          const chance = b.legs.reduce((a, l) => a * (l.status === "WON" || l.status === "VOID" ? 1 : l.status === "LOST" ? 0 : (l.live?.chance ?? 0.5)), 1);
          return (
            <li key={b.id} className="px-4 py-3">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1 space-y-1.5">
                  {b.legs.map((l, i) => (
                    <div key={i} className="min-w-0">
                      <p className={cn("truncate text-[15px] font-semibold leading-tight", l.status === "LOST" && "text-ink-3 line-through")}>{l.label}</p>
                      {l.match ? (
                        <Link href={`/matches/${encodeURIComponent(l.match.id)}`} className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-ink-3">
                          <TeamCrest src={l.match.home.crestUrl} short={l.match.home.shortName} name={l.match.home.name} size="xs" />
                          <span className="truncate">{l.match.home.shortName.length > 3 ? l.match.home.shortName : l.match.home.name}</span>
                          <b className="data text-ink">{l.match.homeScore ?? "–"}-{l.match.awayScore ?? "–"}</b>
                          <span className="truncate">{l.match.away.shortName.length > 3 ? l.match.away.shortName : l.match.away.name}</span>
                          <TeamCrest src={l.match.away.crestUrl} short={l.match.away.shortName} name={l.match.away.name} size="xs" />
                          {l.match.clock && <span className={cn("data shrink-0", l.match.clock !== "terminé" && "text-neg")}>· {l.match.clock}</span>}
                        </Link>
                      ) : (
                        <p className="truncate text-xs text-ink-3">{l.matchLabel}</p>
                      )}
                    </div>
                  ))}
                </div>
                <div className="shrink-0 text-right">
                  <span className={cn("inline-block rounded-full px-2.5 py-1 text-[11px] font-semibold", TONE[b.state].tag, b.state === "won" && "animate-pulse")}>{need ? `encore ${need} but${need > 1 ? "s" : ""}` : LIVE_LABEL[b.state]}</span>
                  <p className="data mt-1 text-xs text-ink-3">{b.kind === "COMBO" ? "combiné · " : ""}cote {n2(b.odds)}</p>
                </div>
              </div>
              <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                <div className={cn("h-full rounded-full transition-[width] duration-1000 ease-out", TONE[b.state].bar, b.state === "won" && "shadow-[0_0_12px_var(--color-pos)]")} style={{ width: `${Math.round(Math.max(0.04, Math.min(1, chance)) * 100)}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="px-4 pb-3 pt-1 text-[11px] text-ink-3">La barre : chance que le pari passe à partir du score actuel (estimation simple, mise à jour chaque minute).</p>
    </section>
  );
}
