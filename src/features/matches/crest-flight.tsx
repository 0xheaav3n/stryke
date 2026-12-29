"use client";

import Link from "next/link";
import { useState, ViewTransition } from "react";
import { TeamCrest } from "@/components/ui/team-crest";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Vol des écussons : en touchant un match, ses deux écussons glissent de la ligne jusqu'à l'en-tête de la fiche
 * (élément partagé de l'API View Transitions, via React). Le squelette de la fiche les reprend aussitôt (ils sont
 * mémorisés au toucher), puis l'en-tête réel prend le relais sous le même nom : le vol ne s'interrompt pas.
 * Navigateur sans cette API : la page change simplement.
 */

type Crest = { src: string | null; short: string; name: string };
/** Dernier match touché (pour le squelette de la fiche qui s'ouvre juste après) */
let last: { id: string; home: Crest; away: Crest; at: number } | null = null;

/** Nom de transition d'un écusson de match (identifiant CSS valide). */
export function crestName(matchId: string, side: "h" | "a") {
  return `crest-${matchId.replace(/[^a-zA-Z0-9_-]/g, "-")}-${side}`;
}

/** Écusson qui peut s'envoler vers la fiche (ou s'y poser). */
export function FlyingCrest({ matchId, side, crest, size = "sm", className }: { matchId: string; side: "h" | "a"; crest: Crest; size?: "sm" | "xl"; className?: string }) {
  return (
    <ViewTransition name={crestName(matchId, side)} share="crest-fly" default="none">
      <TeamCrest src={crest.src} short={crest.short} name={crest.name} size={size} className={className} />
    </ViewTransition>
  );
}

/** Lien vers la fiche qui mémorise les écussons pour le squelette. */
export function MatchLink({ matchId, home, away, className, children }: { matchId: string; home: Crest; away: Crest; className?: string; children: React.ReactNode }) {
  return (
    <Link
      href={`/matches/${encodeURIComponent(matchId)}`}
      className={className}
      data-flash
      onClick={() => (last = { id: matchId, home, away, at: Date.now() })}
    >
      {children}
    </Link>
  );
}

/** Squelette de la fiche : en-tête à la forme réelle, avec les écussons déjà posés s'ils sont connus. */
export function MatchPageSkeleton() {
  // seulement juste après un toucher (sinon, chargement direct de la fiche : pas d'écussons connus)
  const [known] = useState(() => (last && Date.now() - last.at < 8000 ? last : null));
  const id = known?.id ?? "";
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Chargement">
      <div className="relative -mx-4 -mt-5 overflow-hidden bg-surface/60 sm:mx-0 sm:mt-0 sm:rounded-3xl sm:border sm:border-line">
        <div className="flex items-center justify-between px-4 pt-3">
          <Skeleton className="size-9 rounded-full" />
          <Skeleton className="h-3 w-28" />
          <span className="size-9" />
        </div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 pb-9 pt-7">
          {(["h", "a"] as const).map((side, i) => {
            const c = known?.[side === "h" ? "home" : "away"];
            const block = (
              <div key={side} className="flex flex-col items-center gap-2">
                {c ? <FlyingCrest matchId={id} side={side} crest={c} size="xl" /> : <Skeleton className="size-[72px] rounded-full sm:size-20" />}
                <Skeleton className="h-3.5 w-20" />
              </div>
            );
            return i === 0 ? (
              [block, <div key="mid" className="flex flex-col items-center gap-2"><Skeleton className="h-11 w-24" /><Skeleton className="h-3 w-16" /></div>]
            ) : (
              block
            );
          })}
        </div>
      </div>
      <div className="flex gap-1.5">
        {[64, 52, 58, 64, 70].map((w, i) => (
          <Skeleton key={i} className="h-9 rounded-full" style={{ width: w }} />
        ))}
      </div>
      <Skeleton className="h-28 rounded-2xl" />
      <Skeleton className="h-20 rounded-2xl" />
      <Skeleton className="h-44 rounded-2xl" />
    </div>
  );
}
