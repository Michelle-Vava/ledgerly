"use client";

import { useState, type PointerEvent } from "react";
import { formatAxisMoney, labelStride, monthLabel, niceTicks } from "@/lib/chart-scale";
import { formatAmount, type CurrencyCode } from "@/lib/money";
import { Legend, Tooltip, useElementWidth } from "./shared";

export interface FanSeries {
  name: string;
  /** A colour token, fixed per series ("var(--viz-series-1)"). */
  color: string;
  points: { month: string; p10: number; p50: number; p90: number }[];
}

const HEIGHT = 280;
const M = { top: 16, right: 16, bottom: 28, left: 72 };

/**
 * A fan chart: each series' median as a 2px line, its 10th–90th percentile
 * range as a faint band behind it. One axis, zero always visible (running
 * out of cash is the line that matters), a crosshair that snaps to months.
 */
export function FanChart({ series, currency, ariaLabel }: { series: FanSeries[]; currency: CurrencyCode; ariaLabel: string }) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const months = series[0]?.points.map((p) => p.month) ?? [];
  const all = series.flatMap((s) => s.points.flatMap((p) => [p.p10, p.p90]));
  const ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all));
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const plotW = Math.max(0, width - M.left - M.right);
  const plotH = HEIGHT - M.top - M.bottom;
  const step = months.length > 1 ? plotW / (months.length - 1) : 0;
  const x = (i: number) => M.left + i * step;
  const y = (v: number) => M.top + plotH - ((v - lo) / (hi - lo)) * plotH;
  const stride = labelStride(months.length, plotW);

  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setActive(Math.max(0, Math.min(months.length - 1, Math.round(step ? px / step : 0))));
  };

  return (
    <div className="space-y-2">
      <Legend items={series.map((s) => ({ name: s.name, color: s.color, shape: "line" }))} />
      <div ref={ref} className="relative" style={{ height: HEIGHT }}>
        {width > 0 && months.length > 0 && (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-label={ariaLabel}
            tabIndex={0}
            className="block overflow-visible outline-none"
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") setActive((a) => Math.max(0, (a ?? months.length) - 1));
              if (e.key === "ArrowRight") setActive((a) => Math.min(months.length - 1, (a ?? -1) + 1));
            }}
            onFocus={() => setActive((a) => a ?? months.length - 1)}
            onBlur={() => setActive(null)}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--viz-axis)" : "var(--viz-grid)"} strokeWidth={t === 0 ? 1.5 : 1} />
                <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--viz-muted)" className="tabular-nums">
                  {formatAxisMoney(t, currency, Math.max(Math.abs(lo), Math.abs(hi)))}
                </text>
              </g>
            ))}
            {months.map(
              (m, i) =>
                (i % stride === 0 || i === months.length - 1) && (
                  <text key={m} x={x(i)} y={HEIGHT - 8} textAnchor="middle" fontSize={11} fill="var(--viz-muted)">
                    {monthLabel(m, i === 0 || m.endsWith("-01"))}
                  </text>
                ),
            )}
            {series.map((s) => {
              const upper = s.points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i)},${y(p.p90)}`).join("");
              const lower = [...s.points].reverse().map((p, k) => `L${x(s.points.length - 1 - k)},${y(p.p10)}`).join("");
              const median = s.points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i)},${y(p.p50)}`).join("");
              return (
                <g key={s.name}>
                  <path d={`${upper}${lower}Z`} fill={s.color} opacity={0.12} />
                  <path d={median} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                </g>
              );
            })}
            {series.map((s) => {
              const last = s.points[s.points.length - 1];
              return <circle key={`end-${s.name}`} cx={x(s.points.length - 1)} cy={y(last.p50)} r={4} fill={s.color} stroke="var(--viz-surface)" strokeWidth={2} />;
            })}
            {active !== null && (
              <>
                <line x1={x(active)} x2={x(active)} y1={M.top} y2={M.top + plotH} stroke="var(--viz-axis)" strokeWidth={1} />
                {series.map((s) => (
                  <circle key={`a-${s.name}`} cx={x(active)} cy={y(s.points[active].p50)} r={4} fill={s.color} stroke="var(--viz-surface)" strokeWidth={2} />
                ))}
              </>
            )}
            <rect x={M.left} y={M.top} width={plotW} height={plotH} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setActive(null)} />
          </svg>
        )}
        {active !== null && months[active] && (
          <Tooltip
            x={x(active)}
            y={M.top}
            containerWidth={width}
            title={monthLabel(months[active], true)}
            rows={series.flatMap((s) => [
              { key: `${s.name}-m`, color: s.color, label: `${s.name}, expected`, value: formatAmount(s.points[active].p50, currency) },
              {
                key: `${s.name}-r`,
                label: "likely range",
                value: `${formatAxisMoney(s.points[active].p10, currency, 10_000_00)} – ${formatAxisMoney(s.points[active].p90, currency, 10_000_00)}`,
              },
            ])}
          />
        )}
      </div>
    </div>
  );
}
