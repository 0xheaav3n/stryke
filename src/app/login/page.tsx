import { Suspense } from "react";
import { StrykeLogo } from "@/components/brand/stryke-logo";
import { LoginForm } from "@/features/auth/login-form";
import { InstallApp } from "@/features/install/install-app";

export const metadata = { title: "Connexion" };

/** Écran sans navigation : rien de l'application n'est visible avant le code d'accès. */
export default function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-bg px-6 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center">
          <StrykeLogo tagline />
        </div>
        <div className="rounded-2xl border border-line bg-surface p-5">
          <h1 className="mb-1 text-lg font-semibold">Accès privé</h1>
          <p className="mb-4 text-xs text-ink-3">Entrez le code d&apos;accès pour ouvrir Stryke.</p>
          <Suspense fallback={<LoginForm next="/" />}>
            <Form searchParams={searchParams} />
          </Suspense>
        </div>
        <InstallApp variant="card" />
      </div>
    </div>
  );
}

async function Form({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" && sp.next.startsWith("/") && !sp.next.startsWith("//") ? sp.next : "/";
  return <LoginForm next={next} />;
}
