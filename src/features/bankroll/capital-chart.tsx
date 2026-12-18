"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useRef } from "react";
import { useInView, useReducedMotion } from "motion/react";
import type { CapitalPoint } from "./calc";
import { formatMoney } from "@/lib/format";
import { APP_LOCALE, APP_TIMEZONE } from "@/lib/config";

const LINE = "#C5F368";
const GRID = "#24262b";
const TICK = "#8b8f98";

const shortDate = (t: number) =>
  new Intl.DateTimeFormat(APP_LOCALE, { timeZone: APP_TIMEZONE, day: "2-digit", month: "short" }).format(new Date(t));

function TooltipBox({ active, payload, initial }: { active?: boolean; payload?: { payload: CapitalPoint }[]; initial: number }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  const delta = p.capital - initial;
  return (
    <div className="rounded-lg border border-line-strong bg-surface-2 px-3 py-2 text-xs shadow-xl">
      <p className="text-ink-3">
        {p.label === "Départ" ? "Départ" : shortDate(p.t)}
        {p.bets > 0 && ` · ${p.bets} pari${p.bets > 1 ? "s" : ""} (${formatMoney(p.dayProfit, "EUR", true)})`}
      </p>
      <p className="data mt-0.5 text-sm font-semibold text-ink">{formatMoney(p.capital)}</p>
      <p className={`tabular ${delta > 0 ? "text-pos" : delta < 0 ? "text-neg" : "text-ink-3"}`}>{formatMoney(delta, "EUR", true)} vs initial</p>
    </div>
  );
}

/** Mini-courbe du Dashboard. */
export function CapitalSparkline({ points, initial }: { points: CapitalPoint[]; initial: number }) {
  if (points.length < 2) {
    return <div className="grid h-full place-items-center rounded-xl border border-dashed border-line text-xs text-ink-3">Pas encore de pari réglé</div>;
  }
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={points} margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
        <defs>
          <linearGradient id="spark" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={LINE} stopOpacity={0.25} />
            <stop offset="100%" stopColor={LINE} stopOpacity={0} />
          </linearGradient>
        </defs>
        <YAxis hide domain={["dataMin - 10", "dataMax + 10"]} />
        <ReferenceLine y={initial} stroke="#3a3d44" strokeDasharray="3 3" />
        <Tooltip content={<TooltipBox initial={initial} />} cursor={{ stroke: "#4a4e57", strokeWidth: 1 }} />
        <Area type="monotone" dataKey="capital" stroke={LINE} strokeWidth={2} fill="url(#spark)" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "#111214" }} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Courbe complète de la page Bankroll. Une seule série, la ligne pointillée marque le capital initial. */
export function CapitalChart({ points, initial }: { points: CapitalPoint[]; initial: number }) {
  // la courbe se dessine de gauche à droite quand elle arrive à l'écran (directement si l'appareil réduit les animations)
  const box = useRef<HTMLDivElement>(null);
  const seen = useInView(box, { once: true, amount: 0.5 });
  const reduce = useReducedMotion();
  if (points.length < 2) {
    return <div className="grid h-full place-items-center rounded-xl border border-dashed border-line text-sm text-ink-3">La courbe apparaîtra après le premier pari réglé.</div>;
  }
  const data = points;
  return (
    <div ref={box} className="size-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            ticks={data.map((p) => p.t)}
            tickFormatter={(t: number) => (t === data[0]!.t ? "Départ" : shortDate(t))}
            tick={{ fill: TICK, fontSize: 11 }}
            axisLine={{ stroke: "#3a3d44" }}
            tickLine={false}
            minTickGap={28}
            interval="preserveStartEnd"
          />
          <YAxis
            width={56}
            domain={["dataMin - 20", "dataMax + 20"]}
            tickFormatter={(v: number) => `${Math.round(v)} €`}
            tick={{ fill: TICK, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <ReferenceLine y={initial} stroke="#4a4e57" strokeDasharray="4 4" label={{ value: "Initial", fill: TICK, fontSize: 10, position: "insideTopLeft" }} />
          <Tooltip content={<TooltipBox initial={initial} />} cursor={{ stroke: "#4a4e57", strokeWidth: 1 }} />
          {(seen || reduce) && (
            <Line
              type="monotone"
              dataKey="capital"
              stroke={LINE}
              strokeWidth={2}
              dot={{ r: 3, fill: LINE, stroke: "#111214", strokeWidth: 2 }}
              activeDot={{ r: 5, stroke: "#111214", strokeWidth: 2 }}
              isAnimationActive={!reduce}
              animationBegin={150}
              animationDuration={1300}
              animationEasing="ease-out"
            />
          )}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
