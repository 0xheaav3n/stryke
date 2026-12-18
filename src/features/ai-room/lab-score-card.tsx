import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/cn";
import { formatPct } from "@/lib/format";
import type { EvidenceLevel, LabScore } from "./lab-score";

const LEVEL: Record<EvidenceLevel, { label: string; tone: "neutral" | "warn" | "accent" | "pos" }> = {
  AUCUNE: { label: "Pas encore jugeable", tone: "neutral" },
  REUSSITE: { label: "Réussite seulement", tone: "warn" },
  PROFIT: { label: "Bénéfice, pas encore prouvé", tone: "accent" },
  AVANCE: { label: "Avance mesurée", tone: "pos" },
  PROUVE: { label: "Avance prouvée", tone: "pos" },
};

const num = (x: number | null, d = 3) => (x === null ? "—" : x.toFixed(d).replace(".", ","));
const pts = (x: number | null) => (x === null ? "—" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(1).replace(".", ",")} pts`);
const tone = (x: number | null) => (x === null ? "text-ink-3" : x > 0 ? "text-pos" : x < 0 ? "text-neg" : "text-ink-2");

function verdict(s: LabScore): string {
  const t = s.t === null ? "—" : s.t.toFixed(1).replace(".", ",");
  switch (s.level) {
    case "AUCUNE":
      return `Il faut au moins 30 pronos réglés à cote jouable pour commencer à juger (${s.pricedN} pour l'instant).`;
    case "REUSSITE":
      return "Les pronos passent, mais moins souvent que ce que les cotes font payer : à mise fixe, ils perdent de l'argent.";
    case "PROFIT":
      return `Bénéfice à mise fixe, mais le hasard peut encore l'expliquer (t = ${t}, il faut 3).`;
    case "AVANCE":
      return `Avance nette (t = ${t}). Dernière étape : battre aussi la cote de clôture.`;
    case "PROUVE":
      return `Avance nette (t = ${t}) et cote de clôture battue : le meilleur niveau de preuve.`;
  }
}

/** Diagramme de calibration : annoncé (horizontal) contre réalisé (vertical) ; sur la diagonale, le Lab dit vrai. */
function CalibrationPlot({ bins }: { bins: LabScore["calibration"] }) {
  const S = 120;
  const max = Math.max(...bins.map((b) => b.n), 1);
  return (
    <svg viewBox={`-14 -6 ${S + 22} ${S + 22}`} className="h-36 w-36 shrink-0" role="img" aria-label="Calibration : chance annoncée contre part de pronos passés">
      <rect x={0} y={0} width={S} height={S} className="fill-none stroke-line" />
      {[0.25, 0.5, 0.75].map((g) => (
        <line key={g} x1={g * S} x2={g * S} y1={0} y2={S} className="stroke-line" strokeDasharray="2 3" />
      ))}
      <line x1={0} y1={S} x2={S} y2={0} className="stroke-ink-3" strokeDasharray="4 3" />
      {bins.map((b) => (
        <circle key={b.from} cx={b.announced * S} cy={(1 - b.observed) * S} r={2.5 + 4 * Math.sqrt(b.n / max)} className="fill-accent/70 stroke-accent" />
      ))}
      <text x={0} y={S + 12} className="fill-ink-3 text-[9px]">0 %</text>
      <text x={S} y={S + 12} textAnchor="end" className="fill-ink-3 text-[9px]">100 %</text>
      <text x={-4} y={S} textAnchor="end" className="fill-ink-3 text-[9px]">0</text>
      <text x={-4} y={8} textAnchor="end" className="fill-ink-3 text-[9px]">100</text>
    </svg>
  );
}

/**
 * Justesse du Lab : score de Brier face au marché, calibration et niveau de preuve
 * (avance moyenne sur la cote, statistique t, pronos nécessaires, cote de clôture).
 */
export function LabScoreCard({ score: s }: { score: LabScore }) {
  const lvl = LEVEL[s.level];
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-medium text-ink-2">Justesse des pronos</h2>
        <Badge tone={lvl.tone}>{lvl.label}</Badge>
      </div>
      <div className="rounded-2xl border border-line bg-surface px-4 py-4 sm:px-5">
        {s.n === 0 ? (
          <p className="text-xs leading-relaxed text-ink-3">Aucun prono réglé pour l&apos;instant. Chaque prono du Lab est noté automatiquement après le match.</p>
        ) : (
          <>
            <p className="text-xs leading-relaxed text-ink-2">{verdict(s)}</p>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-xs sm:grid-cols-3">
              <div>
                <dt className="text-[10px] uppercase tracking-wide text-ink-3">Pronos réglés</dt>
                <dd className="data mt-0.5 text-sm">
                  {s.won}/{s.n} <span className="text-[11px] text-ink-3">passés</span>
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-wide text-ink-3">Avance sur la cote</dt>
                <dd className={cn("data mt-0.5 text-sm", tone(s.edge))}>{pts(s.edge)}</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-wide text-ink-3">Rendement mise fixe</dt>
                <dd className={cn("data mt-0.5 text-sm", tone(s.roi))}>{formatPct(s.roi)}</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-wide text-ink-3">Brier Lab · marché</dt>
                <dd className="data mt-0.5 text-sm">
                  {num(s.brierLab)} <span className="text-ink-3">·</span> {num(s.brierMarket)}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-wide text-ink-3">Modèle face au marché</dt>
                <dd className={cn("data mt-0.5 text-sm", tone(s.skillVsMarket))}>
                  {formatPct(s.skillVsMarket)} <span className="text-[11px] text-ink-3">({s.modelN})</span>
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-wide text-ink-3">Cote de clôture</dt>
                <dd className={cn("data mt-0.5 text-sm", tone(s.clv))}>
                  {formatPct(s.clv)} <span className="text-[11px] text-ink-3">({s.clvN})</span>
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-[11px] leading-relaxed text-ink-3">
              {s.level === "AUCUNE"
                ? null
                : s.needed !== null
                ? `Pour prouver cette avance, il faudrait environ ${s.needed} pronos (${s.pricedN} pour l'instant).`
                : s.edge !== null
                  ? "Sans avance positive, aucun nombre de pronos ne la prouvera : c'est le prix qui manque, pas l'échantillon."
                  : null}
            </p>
            {s.calibration.length > 0 && (
              <div className="mt-4 flex flex-col gap-3 border-t border-line pt-3 sm:flex-row sm:items-start">
                <CalibrationPlot bins={s.calibration} />
                <div className="min-w-0 flex-1">
                  <p className="mb-1.5 text-[11px] text-ink-3">Quand le Lab annonce… le prono passe :</p>
                  <ul className="space-y-1 text-xs">
                    {s.calibration.map((b) => (
                      <li key={b.from} className="flex items-baseline justify-between gap-2">
                        <span className="text-ink-2">
                          {Math.round(b.from * 100)}–{Math.round(b.to * 100)} %
                        </span>
                        <span className="data">
                          <span className={cn(Math.abs(b.observed - b.announced) > 0.1 && b.n >= 10 ? "text-warn" : "text-ink")}>{Math.round(b.observed * 100)} %</span>
                          <span className="text-ink-3"> sur {b.n}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </>
        )}
        <p className="mt-3 text-[10px] leading-relaxed text-ink-3">
          Avance = part de pronos passés moins la chance que paie la cote (1 / cote). Brier : écart entre chance annoncée et résultat, plus bas = plus juste.
          Modèle face au marché : positif seulement si le modèle de buts prévoit mieux que les cotes. Un même prono compté une fois, sur 12 mois.
        </p>
      </div>
    </section>
  );
}
