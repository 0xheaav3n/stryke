import { Suspense } from "react";
import { StrykeLogo } from "@/components/brand/stryke-logo";
import { LoginForm } from "@/features/auth/login-form";
import { InstallApp } from "@/features/install/install-app";
import { APP_SLOGAN } from "@/lib/config";

export const metadata = { title: "Connexion" };

/**
 * Écran sans navigation : rien de l'application n'est visible avant le code d'accès.
 * Décor : terrain vu de dessus (lignes fines), lueur lime qui respire lentement, grain ; carte en verre dépoli.
 */
export default function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <div className="relative grid min-h-dvh place-items-center overflow-hidden bg-bg px-6 py-10">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div
          className="breathe absolute left-1/2 top-1/2 size-[120vmax] rounded-full"
          style={{ background: "radial-gradient(closest-side, color-mix(in oklab, var(--color-accent) 11%, transparent), transparent 70%)" }}
        />
        <svg className="absolute inset-0 size-full text-accent" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" fill="none" stroke="currentColor" strokeWidth="1" vectorEffect="non-scaling-stroke">
          <g opacity="0.13">
            <line x1="0" y1="500" x2="1000" y2="500" vectorEffect="non-scaling-stroke" />
            <circle cx="500" cy="500" r="190" vectorEffect="non-scaling-stroke" />
            <circle cx="500" cy="500" r="4" fill="currentColor" />
            <rect x="300" y="-20" width="400" height="190" vectorEffect="non-scaling-stroke" />
            <rect x="300" y="830" width="400" height="190" vectorEffect="non-scaling-stroke" />
          </g>
        </svg>
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_35%,var(--color-bg)_85%)]" />
        <div className="grain absolute inset-0" />
      </div>

      <div className="login-rise relative w-full max-w-sm">
        <div className="mb-9 flex justify-center">
          <StrykeLogo tagline />
        </div>
        <div className="glass sheen rounded-2xl border border-line-strong/70 p-5 shadow-[0_30px_80px_-30px_rgb(0_0_0/0.8)]">
          <h1 className="mb-1 text-lg font-semibold">Accès privé</h1>
          <p className="mb-4 text-xs text-ink-3">Entrez le code d&apos;accès pour ouvrir Stryke.</p>
          <Suspense fallback={<LoginForm next="/" />}>
            <Form searchParams={searchParams} />
          </Suspense>
        </div>
        <InstallApp variant="card" />
        <p className="mt-8 flex items-center justify-center gap-3 font-display text-[9px] uppercase tracking-[0.32em] text-ink-3/80">
          <span className="h-px w-8 bg-accent/40" />
          {APP_SLOGAN}
          <span className="h-px w-8 bg-accent/40" />
        </p>
      </div>
    </div>
  );
}

async function Form({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" && sp.next.startsWith("/") && !sp.next.startsWith("//") ? sp.next : "/";
  return <LoginForm next={next} />;
}
