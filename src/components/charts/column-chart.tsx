"use client";

import { useState } from "react";
import { formatAxisMoney, labelStride, monthLabel, niceTicks } from "@/lib/chart-scale";
import { formatAmount, type CurrencyCode } from "@/lib/money";
import { Legend, Tooltip, barPath, useElementWidth } from "./shared";

export interface ColumnSeries {
  name: string;
  /** A CSS colour token, e.g. "var(--viz-series-1)". Fixed per series, never by rank. */
  color: string;
}

export interface ColumnGroup {
  /** "2026-11" */
  month: string;
  values: number[];
}

const HEIGHT = 240;
const M = { top: 20, right: 8, bottom: 28, left: 64 };
const MAX_BAR = 24;
const GAP = 2;

/**
 * Grouped columns by month. One axis, zero baseline, bars capped at 24px
 * with rounded caps, a 2px surface gap between neighbours. Hovering or
 * focusing a month shows every series for it; the latest month is labelled
 * directly.
 */
export function ColumnChart({ series, groups, currency, ariaLabel }: { series: ColumnSeries[]; groups: ColumnGroup[]; currency: CurrencyCode; ariaLabel: string }) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);

  const all = groups.flatMap((g) => g.values);
  const ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all));
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const scaleMax = Math.max(Math.abs(lo), Math.abs(hi));
  const plotW = Math.max(0, width - M.left - M.right);
  const plotH = HEIGHT - M.top - M.bottom;
  const y = (v: number) => M.top + plotH - ((v - lo) / (hi - lo)) * plotH;
  const band = groups.length > 0 ? plotW / groups.length : 0;
  const barW = Math.max(2, Math.min(MAX_BAR, (band * 0.7 - GAP * (series.length - 1)) / series.length));
  const groupW = barW * series.length + GAP * (series.length - 1);
  const stride = labelStride(groups.length, plotW);
  const last = groups.length - 1;

  return (
    <div className="space-y-2">
      <Legend items={series.map((s) => ({ name: s.name, color: s.color, shape: "rect" }))} />
      <div ref={ref} className="relative" style={{ height: HEIGHT }}>
        {width > 0 && (
          <svg width={width} height={HEIGHT} role="img" aria-label={ariaLabel} className="block overflow-visible">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--viz-axis)" : "var(--viz-grid)"} strokeWidth={1} />
                <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--viz-muted)" className="tabular-nums">
                  {formatAxisMoney(t, currency, scaleMax)}
                </text>
              </g>
            ))}

            {groups.map((g, i) => {
              const x0 = M.left + i * band + (band - groupW) / 2;
              const showLabel = i % stride === 0 || i === last;
              const withYear = i === 0 || g.month.endsWith("-01");
              return (
                <g key={g.month}>
                  {g.values.map((v, s) => (
                    <path key={s} d={barPath(x0 + s * (barW + GAP), y(0), y(v), barW)} fill={series[s].color} opacity={active === null || active === i ? 1 : 0.55} />
                  ))}
                  {/* Direct labels on the latest month only: selective, never every point. */}
                  {i === last &&
                    g.values.map((v, s) => (
                      <text key={`l${s}`} x={x0 + s * (barW + GAP) + barW / 2} y={y(Math.max(0, v)) - 5} textAnchor="middle" fontSize={10} fill="var(--viz-text-2)" className="tabular-nums">
                        {formatAxisMoney(v, currency, Math.max(Math.abs(v), 10_000 * 100))}
                      </text>
                    ))}
                  {showLabel && (
                    <text x={M.left + i * band + band / 2} y={HEIGHT - 8} textAnchor="middle" fontSize={11} fill="var(--viz-muted)">
                      {monthLabel(g.month, withYear && groups.length > 6)}
                    </text>
                  )}
                  {/* The hit target is the whole month band, not the thin bars. */}
                  <rect
                    x={M.left + i * band}
                    y={M.top}
                    width={band}
                    height={plotH}
                    fill="transparent"
                    tabIndex={0}
                    aria-label={`${monthLabel(g.month, true)}: ${series.map((s, k) => `${s.name} ${formatAmount(g.values[k], currency)}`).join(", ")}`}
                    onPointerEnter={() => setActive(i)}
                    onPointerLeave={() => setActive(null)}
                    onFocus={() => setActive(i)}
                    onBlur={() => setActive(null)}
                    className="outline-none focus-visible:stroke-[var(--viz-axis)]"
                  />
                </g>
              );
            })}
          </svg>
        )}
        {active !== null && groups[active] && (
          <Tooltip
            x={M.left + active * band + band / 2}
            y={M.top}
            containerWidth={width}
            title={monthLabel(groups[active].month, true)}
            rows={series.map((s, k) => ({ key: s.name, color: s.color, label: s.name, value: formatAmount(groups[active].values[k], currency) }))}
          />
        )}
      </div>
    </div>
  );
}
