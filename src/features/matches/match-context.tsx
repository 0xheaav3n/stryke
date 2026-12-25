import type { FactResult } from "@/server/services/key-facts";
import { readable } from "./summary";

type Team = { id: string; name: string; shortName: string; color: string };

/**
 * Confrontations directes, en simple : le bilan (victoires de chaque équipe, nuls) puis les derniers scores.
 * Rien s'il n'y a aucune confrontation dans les données.
 */
export function HeadToHead({ h2h, home, away }: { h2h: FactResult[]; home: Team; away: Team }) {
  const played = h2h.filter((m) => m.homeScore != null && m.awayScore != null);
  if (!played.length) return null;
  const winner = (m: FactResult) => (m.homeScore! > m.awayScore! ? m.homeTeamId : m.homeScore! < m.awayScore! ? m.awayTeamId : null);
  const hw = played.filter((m) => winner(m) === home.id).length;
  const aw = played.filter((m) => winner(m) === away.id).length;
  const d = played.filter((m) => winner(m) === null).length;
  const n = played.length;
  const cells = [
    { v: hw, label: home.shortName, color: readable(home.color) },
    { v: d, label: d > 1 ? "nuls" : "nul", color: undefined },
    { v: aw, label: away.shortName, color: readable(away.color) },
  ];
  return (
    <section className="lg:col-span-2">
      <p className="mb-2.5 mt-6 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-3">
        Face-à-face · {n} dernier{n > 1 ? "s" : ""}
      </p>
      <div className="rounded-2xl border border-line bg-surface p-4">
        <div className="grid grid-cols-3 text-center">
          {cells.map((c) => (
            <div key={c.label}>
              <p className="figure text-[28px] font-bold leading-none" style={{ color: c.color }}>{c.v}</p>
              <p className="mt-1 truncate text-[11px] text-ink-2">{c.label}</p>
            </div>
          ))}
        </div>
        <div className="mt-3 flex h-1.5 gap-0.5 overflow-hidden rounded-full">
          {hw > 0 && <i style={{ flex: hw, background: home.color }} />}
          {d > 0 && <i className="bg-surface-3" style={{ flex: d }} />}
          {aw > 0 && <i style={{ flex: aw, background: away.color }} />}
        </div>
        <ul className="mt-4 divide-y divide-line">
          {played.slice(0, 5).map((m) => {
            const w = winner(m);
            return (
              <li key={m.kickoff.toISOString()} className="flex items-center gap-3 py-2 text-xs">
                <span className="data w-[4.5rem] shrink-0 text-ink-3">{m.kickoff.toLocaleDateString("fr-FR", { month: "short", year: "numeric", timeZone: "Europe/Paris" })}</span>
                <span className="min-w-0 flex-1 truncate text-right" style={{ color: w === m.homeTeamId ? undefined : "var(--color-ink-2)" }}>{m.homeName}</span>
                <span className="data shrink-0 rounded-md bg-surface-3 px-1.5 py-0.5 font-semibold">{m.homeScore}–{m.awayScore}</span>
                <span className="min-w-0 flex-1 truncate" style={{ color: w === m.awayTeamId ? undefined : "var(--color-ink-2)" }}>{m.awayName}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
