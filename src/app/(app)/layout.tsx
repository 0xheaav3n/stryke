import { Suspense } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { DailyNotice } from "@/features/ai-room/daily-notice";
import { ReviewNotice } from "@/features/ai-room/review-notice";
import { NavTracker } from "@/components/layout/back-button";

/** Pages de l'application (avec navigation). La page de connexion est en dehors de ce groupe. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell>
      {children}
      <DailyNotice />
      <ReviewNotice />
      <Suspense fallback={null}>
        <NavTracker />
      </Suspense>
    </AppShell>
  );
}
