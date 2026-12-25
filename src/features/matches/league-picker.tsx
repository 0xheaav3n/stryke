"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, LayoutGrid } from "lucide-react";
import { cn } from "@/lib/cn";

export interface PickerItem {
  id: string;
  name: string;
  code: string;
  logo: string | null;
  /** logo sombre : affiché en blanc */
  dark?: boolean;
  href: string;
  /** matchs du jour affiché ; 0 = grisée */
  count?: number;
}

/** Petit sélecteur de championnat (logo + code, menu déroulant), à côté de la recherche ou d'un titre. */
export function LeaguePicker({ items, active, all, className }: { items: PickerItem[]; active: string | null; all?: { href: string; count?: number }; className?: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const current = items.find((i) => i.id === active) ?? null;
  return (
    <div ref={box} className={cn("relative shrink-0", className)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`Championnat : ${current?.name ?? "tous"}`}
        className="flex h-11 items-center gap-2 rounded-2xl border border-line bg-surface pl-3 pr-2.5 text-[15px] font-medium hover:border-line-strong"
      >
        {current ? <Logo item={current} /> : <LayoutGrid className="size-5 text-ink-2" />}
        <span>{current ? current.code : "Tous"}</span>
        <ChevronDown className={cn("size-4 text-ink-3 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-40 mt-2 max-h-[60vh] w-64 overflow-y-auto rounded-2xl border border-line-strong bg-surface-2 p-1.5 shadow-2xl">
          {all && <Row href={all.href} active={!active} name="Tous les championnats" count={all.count} icon={<LayoutGrid className="size-5 text-ink-2" />} onPick={() => setOpen(false)} />}
          {items.map((i) => (
            <Row key={i.id} href={i.href} active={i.id === active} name={i.name} count={i.count} icon={<Logo item={i} />} onPick={() => setOpen(false)} />
          ))}
        </div>
      )}
    </div>
  );
}

function Logo({ item }: { item: PickerItem }) {
  return item.logo ? (
    // eslint-disable-next-line @next/next/no-img-element -- logo distant, petit
    <img src={item.logo} alt="" className={cn("size-6 object-contain", item.dark && "brightness-0 invert")} />
  ) : (
    <span className="grid size-6 place-items-center text-[9px] font-bold text-ink-2">{item.code.slice(0, 3)}</span>
  );
}

function Row({ href, active, name, count, icon, onPick }: { href: string; active: boolean; name: string; count?: number; icon: React.ReactNode; onPick: () => void }) {
  return (
    <Link
      href={href}
      scroll={false}
      role="menuitem"
      onClick={onPick}
      className={cn("flex items-center gap-3 rounded-xl px-2.5 py-2 text-[14px] hover:bg-surface-3", active && "bg-surface-3 font-semibold", count === 0 && !active && "opacity-40")}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {count != null && count > 0 && <span className="data text-xs text-ink-3">{count}</span>}
      {active && <Check className="size-4 text-accent" />}
    </Link>
  );
}
