"use client";

import { AlertTriangle } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <EmptyState icon={<AlertTriangle className="size-4" />} title="Une erreur est survenue" className="mt-10">
      <p>{error.message.includes("no such table") ? "La base n'est pas initialisée : lancez npm run setup." : "Les données n'ont pas pu être chargées."}</p>
      <button onClick={reset} className="mt-3 rounded-lg border border-line-strong px-3 py-1.5 text-xs text-ink-2 hover:text-ink">Réessayer</button>
    </EmptyState>
  );
}
