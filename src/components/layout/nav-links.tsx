"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { cn } from "@/lib/cn";
import { NAV_ITEMS, isActive } from "./nav-items";
import { useSlip } from "@/features/bankroll/slip-store";

function SlipCount({ className }: { className?: string }) {
  const n = useSlip().length;
  if (!n) return null;
  return (
    <span className={cn("tabular grid min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-semibold leading-4 text-bg", className)} aria-label={`${n} sélection(s) dans le bulletin`}>
      {n}
    </span>
  );
}

/** Liens de la barre latérale (ordinateur). */
export function SidebarLinks({ pathname }: { pathname: string }) {
  return (
    <nav className="flex flex-col gap-1" aria-label="Navigation principale">
      {NAV_ITEMS.map((item) => {
        const active = isActive(pathname, item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors",
              active ? "text-ink" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
            )}
          >
            {active && (
              <motion.span
                layoutId="sidebar-active"
                className="absolute inset-0 rounded-lg border border-line-strong bg-surface-2"
                transition={{ type: "spring", stiffness: 500, damping: 40 }}
              />
            )}
            <Icon className="relative size-[18px]" strokeWidth={1.75} />
            <span className="relative">{item.label}</span>
            {item.href === "/bankroll" && <SlipCount className="relative ml-auto" />}
          </Link>
        );
      })}
    </nav>
  );
}

/** Barre d'onglets du bas (téléphone). */
export function BottomTabs({ pathname }: { pathname: string }) {
  return (
    <nav aria-label="Navigation principale" className="grid grid-cols-6">
      {NAV_ITEMS.map((item) => {
        const active = isActive(pathname, item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative flex min-h-14 flex-col items-center justify-center gap-1 text-[10.5px] font-medium transition-colors",
              active ? "text-ink" : "text-ink-3 active:text-ink-2",
            )}
          >
            {active && (
              <motion.span
                layoutId="tab-active"
                className="absolute top-0 h-0.5 w-8 rounded-full bg-accent"
                transition={{ type: "spring", stiffness: 500, damping: 40 }}
              />
            )}
            <span className="relative">
              <Icon className="size-[22px]" strokeWidth={active ? 2 : 1.6} />
              {item.href === "/bankroll" && <SlipCount className="absolute -right-2.5 -top-1.5" />}
            </span>
            {item.short}
          </Link>
        );
      })}
    </nav>
  );
}

/** Versions liées à l'URL courante (à placer dans un <Suspense>). */
export function LiveSidebarLinks() {
  return <SidebarLinks pathname={usePathname()} />;
}
export function LiveBottomTabs() {
  return <BottomTabs pathname={usePathname()} />;
}
