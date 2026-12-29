import { Suspense } from "react";
import Link from "next/link";
import { StrykeLogo } from "@/components/brand/stryke-logo";
import { APP_NAME, APP_SLOGAN } from "@/lib/config";
import { BottomTabs, LiveBottomTabs, LiveSidebarLinks, SidebarLinks } from "./nav-links";
import { LogOut, Search } from "lucide-react";
import { logoutAction } from "@/server/actions/auth";
import { InstallApp } from "@/features/install/install-app";
import { AutoRefresh } from "@/features/data/auto-refresh";
import { PullRefresh } from "./pull-refresh";

function LogoutButton({ withLabel = false }: { withLabel?: boolean }) {
  return (
    <form action={logoutAction}>
      <button className="inline-flex items-center gap-2 rounded-lg p-2 text-xs text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink" aria-label="Se déconnecter">
        <LogOut className="size-4" />
        {withLabel && "Se déconnecter"}
      </button>
    </form>
  );
}

function Logo({ tagline = false }: { tagline?: boolean }) {
  return (
    <Link href="/" aria-label={`${APP_NAME} — accueil`} className="rounded-md outline-offset-4">
      <StrykeLogo tagline={tagline} />
    </Link>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh lg:pl-64">
      <AutoRefresh />
      <PullRefresh />
      {/* Ambiance : lumière lime très douce en haut de page et grain photographique (décor, jamais cliquable) */}
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 -z-10 h-[70vh] lg:left-64" style={{ background: "radial-gradient(60% 55% at 50% -10%, color-mix(in oklab, var(--color-accent) 7%, transparent), transparent 70%)" }} />
      <div aria-hidden className="grain pointer-events-none fixed inset-0 z-[60]" />
      {/* Barre latérale — ordinateur */}
      <aside style={{ viewTransitionName: "frame-side" }} className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line bg-[linear-gradient(180deg,var(--color-surface)_0%,var(--color-bg)_45%)] px-4 py-5 lg:flex">
        <Logo tagline />
        <Link href="/recherche" className="mt-7 flex min-h-10 items-center gap-2.5 rounded-xl border border-line bg-surface-2/60 px-3 text-sm text-ink-3 hover:text-ink">
          <Search className="size-4" /> Rechercher…
        </Link>
        <div className="mt-5">
          <Suspense fallback={<SidebarLinks pathname="" />}>
            <LiveSidebarLinks />
          </Suspense>
        </div>
        <div className="mt-auto space-y-3">
          <div className="flex flex-col items-start">
            <InstallApp variant="row" />
            <LogoutButton withLabel />
          </div>
          <p className="flex items-center gap-2 px-1 font-display text-[9px] uppercase tracking-[0.32em] text-ink-3/80">
            <span className="h-px flex-1 bg-accent/40" />
            {APP_SLOGAN}
          </p>
        </div>
      </aside>

      {/* En-tête — téléphone */}
      <header style={{ viewTransitionName: "frame-top" }} className="glass sticky top-0 z-30 px-4 pb-3 pt-[calc(var(--safe-top)+0.75rem)] lg:hidden">
        <span aria-hidden className="hairline-glow absolute inset-x-0 bottom-0 h-px" />
        <div className="flex items-center justify-between gap-3">
          <Logo />
          <div className="flex items-center">
            <Link href="/recherche" aria-label="Rechercher" className="grid size-11 place-items-center rounded-full text-ink-2 hover:text-ink">
              <Search className="size-5" strokeWidth={1.8} />
            </Link>
            <InstallApp variant="icon" />
            <LogoutButton />
          </div>
        </div>
      </header>

      <main className="relative z-0 mx-auto w-full max-w-6xl px-4 pb-[calc(var(--safe-bottom)+7rem)] pt-5 sm:px-6 lg:px-10 lg:pb-12 lg:pt-10">
        {children}
      </main>

      {/* Onglets — téléphone : pilule flottante */}
      <div style={{ viewTransitionName: "frame-tabs" }} className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 pb-[calc(var(--safe-bottom)+0.75rem)] lg:hidden">
        <div className="pointer-events-auto mx-auto max-w-md rounded-full border border-white/[0.07] bg-surface-2/80 shadow-[0_18px_40px_-8px_rgba(0,0,0,0.65)] backdrop-blur-xl backdrop-saturate-150">
          <Suspense fallback={<BottomTabs pathname="" />}>
            <LiveBottomTabs />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
