import { CalendarClock, ExternalLink, Goal, Newspaper, Scale, Shield, Swords, Trophy, TrendingUp, Home } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { getMatchBrief } from "@/server/services/news";
import { getMatchKeyFacts } from "@/server/services/match-facts";
import type { KeyFact } from "@/server/services/key-facts";
import { DigestList } from "./digest-list";

const ICON: Record<KeyFact["kind"], typeof Goal> = {
  odds: Scale,
  table: Trophy,
  form: TrendingUp,
  venue: Home,
  goals: Shield,
  scorer: Goal,
  rest: CalendarClock,
  h2h: Swords,
};

/**
 * « À savoir » : les chiffres clés du match tirés des données réelles (forme, classement, buts, terrain, buteurs,
 * repos, cotes, face-à-face), puis les faits d'actualité des dernières 48 h, chacun avec sa source.
 */
export async function MatchNews({ matchId, homeId, awayId }: { matchId: string; homeId: string; awayId: string }) {
  const [facts, { facts: news, headlines }] = await Promise.all([getMatchKeyFacts(matchId).catch(() => []), getMatchBrief(matchId, homeId, awayId)]);
  return (
    <Card>
      <CardHeader title="À savoir" icon={<Newspaper className="size-4" />} />
      <div className="space-y-4 p-4 sm:p-5">
        {facts.length > 0 ? (
          <ul className="space-y-2.5">
            {facts.map((f, i) => {
              const Icon = ICON[f.kind];
              return (
                <li key={i} className="flex gap-2.5 text-sm leading-snug">
                  <Icon className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
                  <span>
                    {f.text} <span className="text-[11px] text-ink-3">· {f.source}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-ink-3">Pas encore assez de matchs joués dans les données pour dégager des chiffres clés.</p>
        )}

        <div className="border-t border-line pt-3">
          <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-ink-3">Actualité (48 h)</p>
          {!news.length && !headlines.length ? (
            <p className="text-sm text-ink-3">Aucun article récent sur ces deux équipes dans nos sources.</p>
          ) : (
            <>
              {news.length > 0 && <DigestList items={news} />}
              {headlines.length > 0 && (
                <ul className={news.length ? "mt-3 space-y-2 border-t border-line pt-3" : "space-y-2"}>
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
      </div>
    </Card>
  );
}
