import { ExternalLink, Newspaper } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { getMatchBrief } from "@/server/services/news";
import { DigestList } from "./digest-list";

/** « À savoir » : les faits utiles des dernières 48 h sur les deux équipes, chacun avec sa source. */
export async function MatchNews({ matchId, homeId, awayId }: { matchId: string; homeId: string; awayId: string }) {
  const { facts, headlines } = await getMatchBrief(matchId, homeId, awayId);
  return (
    <Card>
      <CardHeader title="À savoir" icon={<Newspaper className="size-4" />} />
      <div className="p-4 sm:p-5">
        {!facts.length && !headlines.length ? (
          <p className="text-sm text-ink-3">Rien de notable dans l&apos;actualité récente pour ces deux équipes.</p>
        ) : (
          <>
            {facts.length > 0 && <DigestList items={facts} />}
            {headlines.length > 0 && (
              <ul className={facts.length ? "mt-3 space-y-2 border-t border-line pt-3" : "space-y-2"}>
                {headlines.map((a) => (
                  <li key={a.id} className="text-sm">
                    <a href={a.canonicalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-start gap-1 hover:underline">
                      {a.title}
                      <ExternalLink className="mt-1 size-3 shrink-0 text-ink-3" />
                    </a>
                    <p className="text-[11px] text-ink-3">{a.source.name}</p>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
