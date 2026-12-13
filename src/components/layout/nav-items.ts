import { Banknote, BrainCircuit, CalendarDays, LayoutDashboard, Newspaper, Radio, type LucideIcon } from "lucide-react";

export interface NavItem {
  href: "/" | "/live" | "/news" | "/matches" | "/lab" | "/bankroll";
  label: string;
  short: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Dashboard", short: "Accueil", icon: LayoutDashboard },
  { href: "/live", label: "Direct", short: "Direct", icon: Radio },
  { href: "/news", label: "Actualité", short: "Actu", icon: Newspaper },
  { href: "/matches", label: "Match Center", short: "Matchs", icon: CalendarDays },
  { href: "/lab", label: "Lab", short: "Lab", icon: BrainCircuit },
  { href: "/bankroll", label: "Bankroll", short: "Bankroll", icon: Banknote },
];

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
