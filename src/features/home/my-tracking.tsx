import Link from "next/link";
import { Flame, Ticket, X } from "lucide-react";
import { formatMoney, formatOdds } from "@/lib/format";
import { liveLabel } from "@/features/live/labels";
import { dismissBilanAction } from "@/server/actions/home";
import { cn } from "@/lib/cn";
import { legPick } from "@/features/bankroll/combo";
import type { getHome } from "@/server/services/home";

type Home = Awaited<ReturnType<typeof getHome>>;
type Bet = Home["pending"][number];

const DAY = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });
const dayLabel = (key: string) => DAY.format(new Date(`${key}T12:00:00Z`));

const LEG_STATE: Record<string, { label: string; cls: string }> = {
  WON: { label: "gagné", cls: "text-pos" },
  LOST: { label: "perdu", cls: "text-neg" },
  VOID: { label: "remboursé", cls: "text-ink-3" },
};

/** État lisible d'une sélection : résultat si réglée, sinon score et minute en direct, sinon à venir. */
function legState(l: Bet["legs"][number]) {
  if (LEG_STATE[l.status]) return LEG_STATE[l.status]!;
  const m = l.match;
  if (m?.status === "LIVE") return { label: `${liveLabel({ ...m, injuryTime: null })} · ${m.homeScore ?? 0}-${m.awayScore ?? 0}`, cls: "text-accent" };
  if (m?.status === "FINISHED") return { label: `terminé ${m.homeScore}-${m.awayScore} · règlement en cours`, cls: "text-ink-2" };
  return { label: "à venir", cls: "text-ink-3" };
}

/** Zone « Mon suivi » : billet en cours, série de paris gagnés, capital suivi, dernier bilan. */
export function MyTracking({ home }: { home: Home }) {
  const { summary, streak, pending, lastDay, currency } = home;
  return (
    <div className="space-y-3">
      {/* série */}
      <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3.5">
        <Flame className={cn("size-5 shrink-0", streak.current > 0 ? "text-accent" : "text-ink-3")} />
        <p className="min-w-0 flex-1 text-[13px] text-ink-2">
          <span className="font-semibold text-ink">Série en cours</span> · {streak.current > 1 ? "paris gagnés d'affilée" : streak.current === 1 ? "pari gagné" : "aucun pari gagné d'affilée"} · record {streak.record}
        </p>
        <p className="figure text-2xl font-semibold leading-none">{streak.current}</p>
      </div>

      {/* billet en cours */}
      <div className="rounded-2xl border border-line bg-surface">
        <p className="flex items-center gap-1.5 border-b border-line px-3.5 py-2 text-[11px] font-medium text-ink-2">
          <Ticket className="size-3.5 text-ink-3" /> Billet en cours
          {pending.length > 0 && <span className="ml-auto text-ink-3">{pending.length} pari{pending.length > 1 ? "s" : ""} · mise {formatMoney(summary.pendingStake, currency)}</span>}
        </p>
        {pending.length ? (
          <ul className="divide-y divide-line">
            {pending.slice(0, 6).map((b) => (
              <li key={b.id} className="px-3.5 py-2.5">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-medium">{b.kind === "COMBO" ? `Combiné · ${b.legs.length} sélections` : "Simple"}</span>
                  <span className="data text-ink-2">
                    cote {formatOdds(b.odds)} · {formatMoney(b.stake, currency)}
                  </span>
                </div>
                <ul className="mt-1.5 space-y-1">
                  {(b.legs.length ? b.legs : [{ id: b.id, matchLabel: b.matchLabel, market: b.market, selection: b.selection, status: b.status, match: null }]).map((l) => {
                    const st = legState(l as Bet["legs"][number]);
                    return (
                      <li key={l.id} className="flex items-baseline justify-between gap-2 text-[12px]">
                        <span className="min-w-0 text-ink-2">
                          <span className="text-ink">{legPick(l.matchLabel, l.market, l.selection)}</span> · {l.matchLabel}
                        </span>
                        <span className={cn("shrink-0 text-[11px]", st.cls)}>{st.label}</span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-3.5 py-4 text-sm text-ink-2">
            Aucun pari en cours.{" "}
            <Link href="#avis-lab" className="font-medium text-accent">
              Voir l&apos;avis du Lab ›
            </Link>
          </p>
        )}
      </div>

      {/* dernier bilan */}
      {lastDay && (
        <div className="rounded-2xl border border-line bg-surface px-3.5 py-3 text-xs">
          <p className="text-[11px] font-medium text-ink-2">Dernier bilan · {dayLabel(lastDay.day)}</p>
          <p className="mt-1">
            <span className="text-pos">{lastDay.won} gagné{lastDay.won > 1 ? "s" : ""}</span> · <span className="text-neg">{lastDay.lost} perdu{lastDay.lost > 1 ? "s" : ""}</span>
            {lastDay.voids > 0 && <span className="text-ink-3"> · {lastDay.voids} remboursé{lastDay.voids > 1 ? "s" : ""}</span>}
            <span className={cn("data ml-2 font-semibold", lastDay.profit > 0 ? "text-pos" : lastDay.profit < 0 ? "text-neg" : "text-ink-2")}>{formatMoney(lastDay.profit, currency, true)}</span>
          </p>
        </div>
      )}
    </div>
  );
}

/** Carte « Bilan » : ce qui s'est passé sur les paris suivis depuis la dernière visite. Se ferme. */
export function BilanCard({ home }: { home: Home }) {
  const b = home.bilan;
  if (!b) return null;
  return (
    <section className="relative rounded-2xl border border-accent/30 bg-accent/[0.06] p-4">
      <form action={dismissBilanAction} className="absolute right-2 top-2">
        <button type="submit" aria-label="Fermer le bilan" className="grid size-8 place-items-center rounded-lg text-ink-3 hover:text-ink">
          <X className="size-4" />
        </button>
      </form>
      <p className="text-[11px] font-medium uppercase tracking-wider text-accent">Bilan</p>
      <p className="mt-1 pr-8 text-base font-semibold">
        {b.won} gagné{b.won > 1 ? "s" : ""}, {b.lost} perdu{b.lost > 1 ? "s" : ""}
        {b.voids ? `, ${b.voids} remboursé${b.voids > 1 ? "s" : ""}` : ""} ·{" "}
        <span className={b.profit > 0 ? "text-pos" : b.profit < 0 ? "text-neg" : ""}>{formatMoney(b.profit, home.currency, true)}</span>
      </p>
      <ul className="mt-2.5 space-y-1.5">
        {b.bets.slice(0, 8).map((x) => (
          <li key={x.id} className="flex items-baseline justify-between gap-2 text-[12px]">
            <span className="min-w-0 text-ink-2">
              <span className="text-ink">{x.kind === "COMBO" ? `Combiné (${x.legs.length})` : legPick(x.matchLabel, x.market, x.selection)}</span> · {x.kind === "COMBO" ? x.legs.map((l) => l.matchLabel).join(", ") : x.matchLabel}
            </span>
            <span className={cn("shrink-0 font-medium", LEG_STATE[x.status]?.cls)}>{LEG_STATE[x.status]?.label}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2.5 text-[12px] text-ink-2">
        Série : <span className="font-semibold text-ink">{home.streak.current}</span> · record {home.streak.record}
      </p>
    </section>
  );
}

/** Capital en un coup d'œil, avec sa courbe (paris réglés) et le résultat des 7 derniers jours. */
export function CapitalCard({ home }: { home: Home }) {
  const { summary, curve, week, currency } = home;
  const W = 140, H = 56;
  const min = Math.min(...curve), max = Math.max(...curve);
  const span = max - min || 1;
  const pts = curve.map((v, i) => [curve.length > 1 ? (i / (curve.length - 1)) * W : W, H - 6 - ((v - min) / span) * (H - 12)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const up = curve.at(-1)! >= curve[0]!;
  const tone = up ? "var(--color-accent)" : "var(--color-neg)";
  return (
    <Link href="/bankroll" className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-4 active:bg-surface-2">
      <div className="min-w-0">
        <p className="text-xs text-ink-3">Capital</p>
        <p className="figure text-[28px] font-semibold leading-tight tracking-tight">{formatMoney(summary.currentCapital, currency)}</p>
        <p className={cn("text-xs font-semibold", week > 0 ? "text-pos" : week < 0 ? "text-neg" : "text-ink-3")}>
          {week ? `${formatMoney(week, currency, true)} cette semaine` : `${formatMoney(summary.profit, currency, true)} depuis le début`}
        </p>
      </div>
      {curve.length > 1 && (
        <svg viewBox={`0 0 ${W} ${H}`} className="ml-auto h-14 w-36 shrink-0 overflow-visible" aria-hidden>
          <defs>
            <linearGradient id="cap-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={tone} stopOpacity="0.32" />
              <stop offset="1" stopColor={tone} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`${line} L${W} ${H} L0 ${H}Z`} fill="url(#cap-fill)" />
          <path d={line} fill="none" stroke={tone} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={pts.at(-1)![0]} cy={pts.at(-1)![1]} r="3.5" fill={tone} />
        </svg>
      )}
    </Link>
  );
}
