import { Banknote, CalendarDays, LayoutDashboard, Radio, Trophy, Users, type LucideIcon } from "lucide-react";

export interface NavItem {
  href: "/" | "/live" | "/classement" | "/matches" | "/joueurs" | "/bankroll";
  label: string;
  short: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Accueil", short: "Accueil", icon: LayoutDashboard },
  { href: "/live", label: "Direct", short: "Direct", icon: Radio },
  { href: "/classement", label: "Classement", short: "Classement", icon: Trophy },
  { href: "/matches", label: "Match Center", short: "Matchs", icon: CalendarDays },
  { href: "/joueurs", label: "Joueurs", short: "Joueurs", icon: Users },
  { href: "/bankroll", label: "Bankroll", short: "Bankroll", icon: Banknote },
];

export function isActive(pathname: string, href: string) {
  // fiche d'un joueur (/classement/joueur/…) : onglet Joueurs
  const player = pathname.startsWith("/classement/joueur/");
  if (href === "/joueurs") return player || pathname === href || pathname.startsWith(`${href}/`);
  if (href === "/classement" && player) return false;
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
