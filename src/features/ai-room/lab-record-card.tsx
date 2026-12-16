import { AgentAvatar } from "@/features/ai-room/agent-avatar";
import { formatPct } from "@/lib/format";
import { cn } from "@/lib/cn";
import type { AgentRecord, TierRecord } from "./lab-record";

const TIER_LABEL: Record<string, string> = { CARTE: "Valeur", PRONO: "Angles (sans mise)", PRUDENT: "Prudent", EQUILIBRE: "Équilibré", AUDACIEUX: "Audacieux" };

const tone = (x: number | null) => (x === null ? "text-ink-3" : x > 0 ? "text-pos" : x < 0 ? "text-neg" : "text-ink-2");

/**
 * Bilan du Lab : suivi automatique, sans mise réelle, de chaque option proposée (réglée sur le score final).
 * Réussite, ROI à mise fixe (1 unité par option) et CLV (cote prise comparée à la dernière cote avant le match).
 */
export function LabRecord({
  record,
  agents,
}: {
  record: { d7: TierRecord[]; d30: TierRecord[]; agents: AgentRecord[] };
  agents: { id: string; name: string; accent: string }[];
}) {
  const total30 = record.d30.reduce((a, r) => a + r.settled + r.pending, 0);
  return (
    <section>
      <h2 className="mb-3 text-sm font-medium text-ink-2">Bilan du Lab</h2>
      <div className="rounded-2xl border border-line bg-surface px-4 py-4 sm:px-5">
        {total30 === 0 ? (
          <p className="text-xs leading-relaxed text-ink-3">
            Aucune option suivie pour l&apos;instant. Chaque option proposée par une analyse est suivie automatiquement (sans mise réelle) et réglée sur le score final.
          </p>
        ) : (
          <>
            <div className="-mx-1 overflow-x-auto">
              <table className="w-full min-w-[420px] text-xs">
                <thead>
                  <tr className="text-[10px] uppercase tracking-wide text-ink-3">
                    <th className="px-1 pb-2 text-left font-medium">Niveau</th>
                    <th className="px-1 pb-2 text-right font-medium">7 j · réussite</th>
                    <th className="px-1 pb-2 text-right font-medium">7 j · ROI</th>
                    <th className="px-1 pb-2 text-right font-medium">30 j · réussite</th>
                    <th className="px-1 pb-2 text-right font-medium">30 j · ROI</th>
                    <th className="px-1 pb-2 text-right font-medium">CLV</th>
                  </tr>
                </thead>
                <tbody>
                  {record.d30.map((r30, i) => {
                    const r7 = record.d7[i]!;
                    // niveau sans aucune option sur 30 jours (ancien mode débat) : ligne masquée
                    if (!r30.settled && !r30.pending) return null;
                    return (
                      <tr key={r30.tier} className="border-t border-line">
                        <td className="px-1 py-2 font-medium">{TIER_LABEL[r30.tier] ?? r30.tier}</td>
                        <td className="data px-1 py-2 text-right text-ink-2">
                          {r7.settled ? `${r7.won}/${r7.settled}` : "—"}
                        </td>
                        <td className={cn("data px-1 py-2 text-right", tone(r7.roi))}>{formatPct(r7.roi)}</td>
                        <td className="data px-1 py-2 text-right text-ink-2">
                          {r30.settled ? `${r30.won}/${r30.settled}` : "—"}
                          {r30.pending ? <span className="text-ink-3"> (+{r30.pending})</span> : null}
                        </td>
                        <td className={cn("data px-1 py-2 text-right", tone(r30.roi))}>{formatPct(r30.roi)}</td>
                        <td className={cn("data px-1 py-2 text-right", tone(r30.clv))}>{formatPct(r30.clv)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {record.agents.length > 0 && (
              <div className="mt-4 border-t border-line pt-3">
                <p className="mb-2 text-[11px] text-ink-3">Votes « pour » des spécialistes sur les sélections réglées (30 j)</p>
                <ul className="flex flex-wrap gap-x-4 gap-y-2">
                  {agents
                    .map((a) => ({ a, r: record.agents.find((x) => x.agentId === a.id) }))
                    .filter((x) => x.r)
                    .map(({ a, r }) => (
                      <li key={a.id} className="flex items-center gap-2 text-xs">
                        <AgentAvatar id={a.id} accent={a.accent} size="sm" />
                        <span>
                          <span className="font-medium">{a.name}</span>{" "}
                          <span className="data text-ink-2">
                            {r!.won}/{r!.pour}
                          </span>
                        </span>
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </>
        )}
        <p className="mt-3 text-[10px] leading-relaxed text-ink-3">
          Suivi automatique sans argent réel : ROI à mise fixe d&apos;une unité par option ; CLV = cote prise comparée à la cote relevée dans l&apos;heure avant le match (positive = l&apos;option battait le marché ; « — » sans relevé). Entre parenthèses : options en attente.
        </p>
      </div>
    </section>
  );
}
