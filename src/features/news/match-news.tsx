import Link from "next/link";
import { AlertTriangle, ExternalLink, Newspaper } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import { categoryLabel } from "@/server/news/categories";
import { IMPACT_LABEL, type ImpactLevel } from "@/server/news/status";
import { getMatchNews } from "@/server/services/news";
import { ConfirmationBadge } from "./confirmation-badge";

const GROUPS: { title: string; cats: string[] }[] = [
  { title: "Absences et retours", cats: ["INJURY", "SUSPENSION", "RETURN"] },
  { title: "Compositions", cats: ["OFFICIAL_LINEUP", "PROBABLE_LINEUP"] },
  { title: "Déclarations", cats: ["STATEMENT"] },
  { title: "Tactique", cats: ["TACTICS"] },
  { title: "Controverses et contexte", cats: ["INTERNAL_TENSION", "INSTITUTIONAL", "REFEREE", "COACH_CHANGE", "EXTERNAL", "FATIGUE", "MOTIVATION"] },
  { title: "Autres actualités", cats: ["TRANSFER", "GENERAL"] },
];
const IMPACT_TONE: Record<ImpactLevel, string> = {
  UNKNOWN: "border-line-strong bg-surface-2 text-ink-2",
  NONE: "border-line-strong bg-surface-2 text-ink-2",
  LOW: "border-line-strong bg-surface-2 text-ink",
  MODERATE: "border-warn/30 bg-warn/10 text-warn",
  HIGH: "border-neg/30 bg-neg/10 text-neg",
  CRITICAL: "border-neg/50 bg-neg/15 text-neg",
};

/** Bloc « Actualité & contexte » : dernières informations rattachées, contradictions, indicateur d'impact justifié. */
export async function MatchNews({ matchId }: { matchId: string }) {
  const { articles, impact, collectionWorks, pendingImpacts } = await getMatchNews(matchId);
  const conflicts = articles.filter((a) => a.conflictsA.length + a.conflictsB.length > 0);
  return (
    <Card>
      <CardHeader title="Actualité & contexte" icon={<Newspaper className="size-4" />} hint="Rattachement automatique par clubs cités ; un rattachement incertain n'est pas forcé." />
      <div className="space-y-4 p-4 sm:p-5">
        <div className={cn("rounded-xl border px-3 py-2.5", IMPACT_TONE[impact.level])}>
          <p className="text-xs">Impact contextuel</p>
          <p className="text-base font-semibold">{IMPACT_LABEL[impact.level]}</p>
          <p className="mt-0.5 text-[11px] opacity-80">
            {impact.level === "UNKNOWN"
              ? "Aucune source d'actualité n'a encore répondu : l'absence d'information ne signifie pas l'absence d'absents."
              : impact.reasons.length
                ? `Indicateur de contexte (pas une probabilité), fondé sur : ${impact.reasons.map((r) => `${r.why} (${r.article.source})`).join(" ; ")}.`
                : "Aucune information à effet sportif direct dans les 7 derniers jours parmi les sources collectées."}
          </p>
        </div>

        {pendingImpacts.length > 0 && (
          <Link href="/lab" className="flex items-start gap-2 rounded-xl border border-warn/30 bg-warn/[0.06] px-3 py-2.5 text-xs text-warn">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            Une information importante est arrivée après la dernière analyse du Lab : à examiner (relance possible, l&apos;ancienne version est conservée).
          </Link>
        )}

        {conflicts.length > 0 && (
          <div className="rounded-xl border border-neg/30 bg-neg/[0.06] px-3 py-2.5 text-xs text-neg">
            <p className="font-medium">Contradictions entre sources</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {conflicts.slice(0, 3).map((a) => (
                <li key={a.id}>{[...a.conflictsA, ...a.conflictsB][0].description}</li>
              ))}
            </ul>
          </div>
        )}

        {!articles.length ? (
          <p className="text-sm text-ink-3">
            {collectionWorks ? "Aucune actualité pertinente rattachée à ce match dans les sources collectées." : "Collecte d'actualités indisponible pour le moment (voir Actualité › Sources)."}
          </p>
        ) : (
          GROUPS.map((g) => {
            const list = articles.filter((a) => g.cats.includes(a.categoryId ?? "GENERAL")).slice(0, 5);
            if (!list.length) return null;
            return (
              <section key={g.title}>
                <h3 className="mb-1.5 text-xs font-medium text-ink-3">{g.title}</h3>
                <ul className="space-y-2">
                  {list.map((a) => (
                    <li key={a.id} className="text-sm">
                      <a href={a.canonicalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-start gap-1 font-medium hover:underline">
                        {a.title}
                        <ExternalLink className="mt-1 size-3 shrink-0 text-ink-3" />
                      </a>
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-3">
                        {a.source.name} · {a.publishedAt ? formatDateTime(a.publishedAt) : "non daté"} · {categoryLabel(a.categoryId)}
                        <ConfirmationBadge level={a.confirmation} />
                        {a.linkConfidence < 1 && <span title={a.linkReason}>rattachement probable</span>}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </div>
    </Card>
  );
}
