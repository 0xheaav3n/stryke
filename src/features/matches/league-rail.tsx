import Link from "next/link";
import { LayoutGrid } from "lucide-react";
import { cn } from "@/lib/cn";
import { leagueInfo } from "./league-logos";

export interface RailItem {
  id: string;
  name: string;
  href: string;
  /** matchs du jour affiché (pastille) ; 0 = compétition grisée */
  count?: number;
}

/** Rangée de logos de championnats : un toucher filtre la page sur la compétition. */
export function LeagueRail({ items, active, all }: { items: RailItem[]; active: string | null; all?: { href: string; count?: number } }) {
  return (
    <nav aria-label="Championnats" className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-3 pb-1 sm:mx-0 sm:px-0">
      {all && <Tile href={all.href} active={!active} label="Tous" count={all.count} icon={<LayoutGrid className="size-5 text-ink-2" />} />}
      {items.map((c) => {
        const info = leagueInfo(c);
        return (
          <Tile
            key={c.id}
            href={c.href}
            active={active === c.id}
            label={info.short}
            title={c.name}
            count={c.count}
            icon={
              info.logo ? (
                // eslint-disable-next-line @next/next/no-img-element -- logo distant, petit, sans optimisation utile
                <img src={info.logo} alt="" loading="lazy" className="size-8 object-contain" />
              ) : (
                <span className="text-[11px] font-bold text-ink-2">{info.initials}</span>
              )
            }
          />
        );
      })}
    </nav>
  );
}

function Tile({ href, active, label, title, count, icon }: { href: string; active: boolean; label: string; title?: string; count?: number; icon: React.ReactNode }) {
  const empty = count === 0;
  return (
    <Link
      href={href}
      scroll={false}
      title={title}
      aria-current={active ? "page" : undefined}
      className={cn("group flex w-[68px] shrink-0 flex-col items-center gap-1.5 rounded-2xl py-1.5 transition-opacity", empty && !active && "opacity-40")}
    >
      <span
        className={cn(
          "relative grid size-14 place-items-center rounded-2xl border transition-colors",
          active ? "border-accent bg-accent/10 shadow-[0_0_0_1px_var(--color-accent)]" : "border-line bg-surface group-hover:border-line-strong",
        )}
      >
        {icon}
        {count != null && count > 0 && (
          <span className={cn("data absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[10px] font-semibold", active ? "bg-accent text-bg" : "bg-surface-3 text-ink")}>
            {count}
          </span>
        )}
      </span>
      <span className={cn("w-full truncate text-center text-[11px]", active ? "font-semibold text-ink" : "text-ink-2")}>{label}</span>
    </Link>
  );
}
