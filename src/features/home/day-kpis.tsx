import Link from "next/link";
import { formatMoney } from "@/lib/format";

/** Montant arrondi à l'unité (la tuile est étroite) */
const whole = (v: number, currency: string) => formatMoney(Math.round(v), currency).replace(/[,.]00(?=\D*$)/, "");
import { cn } from "@/lib/cn";

/** Ta journée en trois chiffres : capital, paris en cours, pronos du Lab passés aujourd'hui. */
export function DayKpis({
  capital,
  week,
  currency,
  pending,
  live,
  lab,
}: {
  capital: number;
  week: number;
  currency: string;
  pending: number;
  live: number;
  lab: { won: number; settled: number; total: number };
}) {
  const tile = "min-w-0 rounded-2xl border border-line bg-surface px-3 py-2.5 transition-colors active:bg-surface-2";
  return (
    <div className="grid grid-cols-3 gap-2">
      <Link href="/bankroll" className={tile}>
        <span className="block text-[11px] text-ink-3">Bankroll</span>
        <span className="figure block truncate text-[17px] font-semibold tracking-tight">{whole(capital, currency)}</span>
        <span className={cn("block truncate text-[11px] font-medium", week > 0 ? "text-pos" : week < 0 ? "text-neg" : "text-ink-3")}>
          {week ? `${week > 0 ? "+" : "−"}${whole(Math.abs(week), currency)} semaine` : "stable"}
        </span>
      </Link>
      <Link href="/bankroll#paris-titre" className={tile}>
        <span className="block text-[11px] text-ink-3">Paris en cours</span>
        <span className="figure block text-[17px] font-semibold tracking-tight">{pending}</span>
        <span className={cn("block truncate text-[11px] font-medium", live ? "text-neg" : "text-ink-3")}>{live ? `${live} en direct` : pending ? "à venir" : "aucun"}</span>
      </Link>
      <Link href="/bankroll#bilan-lab" className={tile}>
        <span className="block text-[11px] text-ink-3">Lab aujourd&apos;hui</span>
        <span className="figure block text-[17px] font-semibold tracking-tight">{lab.settled ? `${lab.won}/${lab.settled}` : lab.total}</span>
        <span className={cn("block truncate text-[11px] font-medium", lab.settled ? (lab.won * 2 >= lab.settled ? "text-pos" : "text-neg") : "text-ink-3")}>
          {lab.settled ? `prono${lab.won > 1 ? "s" : ""} passé${lab.won > 1 ? "s" : ""}` : lab.total ? `prono${lab.total > 1 ? "s" : ""} à suivre` : "pas de prono"}
        </span>
      </Link>
    </div>
  );
}
