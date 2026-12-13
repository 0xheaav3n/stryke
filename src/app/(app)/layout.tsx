import { AppShell } from "@/components/layout/app-shell";

/** Pages de l'application (avec navigation). La page de connexion est en dehors de ce groupe. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
