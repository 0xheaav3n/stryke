"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { cn } from "@/lib/cn";
import { NAV_ITEMS, isActive } from "./nav-items";
import { useSlip } from "@/features/bankroll/slip-store";

/** Sens de la transition vers un onglet : vers la droite de la barre = « en avant ». */
function navTypes(pathname: string, href: string): string[] | undefined {
  const from = NAV_ITEMS.findIndex((i) => isActive(pathname, i.href));
  const to = NAV_ITEMS.findIndex((i) => i.href === href);
  if (from < 0 || to < 0 || from === to) return undefined;
  return [to > from ? "nav-forward" : "nav-back"];
}

function SlipCount({ className }: { className?: string }) {
  const n = useSlip().length;
  if (!n) return null;
  return (
    <span className={cn("tabular grid min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-semibold leading-4 text-bg", className)} aria-label={`${n} sélection(s) dans mes paris`}>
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
            transitionTypes={navTypes(pathname, item.href)}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors",
              active ? "text-ink" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
            )}
          >
            {active && (
              <motion.span
                layoutId="sidebar-active"
                className="sheen absolute inset-0 rounded-lg border border-line-strong bg-surface-2"
                transition={{ type: "spring", stiffness: 500, damping: 40 }}
              >
                <span className="absolute inset-y-2.5 left-0 w-0.5 rounded-full bg-accent shadow-[0_0_10px_var(--color-accent)]" />
              </motion.span>
            )}
            <span className="relative inline-flex" data-slip-target={item.href === "/lab" ? "" : undefined}>
              <Icon className={cn("size-[18px] transition-colors", active && "text-accent")} strokeWidth={1.75} />
            </span>
            <span className="relative">{item.label}</span>
            {item.href === "/lab" && <SlipCount className="relative ml-auto" />}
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
            transitionTypes={navTypes(pathname, item.href)}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group relative flex min-h-14 flex-col items-center justify-center gap-1 text-[10.5px] font-medium transition-colors",
              active ? "text-ink" : "text-ink-3 active:text-ink-2",
            )}
          >
            {active && (
              <>
                <motion.span
                  layoutId="tab-active"
                  className="absolute top-0 h-0.5 w-8 rounded-full bg-accent shadow-[0_0_12px_1px_var(--color-accent)]"
                  transition={{ type: "spring", stiffness: 500, damping: 40 }}
                />
                <motion.span
                  layoutId="tab-active-glow"
                  aria-hidden
                  className="absolute top-0 h-8 w-14 rounded-b-full"
                  style={{ background: "radial-gradient(closest-side, color-mix(in oklab, var(--color-accent) 22%, transparent), transparent)" }}
                  transition={{ type: "spring", stiffness: 500, damping: 40 }}
                />
              </>
            )}
            <span className="relative transition-transform duration-200 group-active:scale-90" data-slip-target={item.href === "/lab" ? "" : undefined}>
              <Icon className={cn("size-[22px] transition-colors", active && "text-accent")} strokeWidth={active ? 2 : 1.6} />
              {item.href === "/lab" && <SlipCount className="absolute -right-2.5 -top-1.5" />}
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
