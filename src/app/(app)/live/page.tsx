import { connection } from "next/server";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { LiveBoard } from "@/features/live/live-board";
import { getLiveBoard } from "@/server/services/live";
import { Reveal } from "@/components/ui/reveal";

export const metadata = { title: "Direct" };

export default function LivePage() {
  return (
    <>
      <PageHeader eyebrow="Multi-matchs · temps réel" title="Direct" description="Tous les matchs du jour des compétitions suivies, actualisés automatiquement." />
      <Reveal
        fallback={
          <div className="space-y-3">
            <Skeleton className="h-12" />
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <Skeleton className="h-32" />
              <Skeleton className="h-32" />
              <Skeleton className="h-32" />
            </div>
          </div>
        }
      >
        <Board />
      </Reveal>
    </>
  );
}

async function Board() {
  await connection();
  // affichage immédiat depuis la base ; le tableau s'actualise ensuite tout seul (/api/live)
  return <LiveBoard initial={await getLiveBoard()} />;
}
