import { AppShell } from "@/components/layout/app-shell";
import { DailyNotice } from "@/features/ai-room/daily-notice";

/** Pages de l'application (avec navigation). La page de connexion est en dehors de ce groupe. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell>
      {children}
      <DailyNotice />
    </AppShell>
  );
}
