"use client";

import { useState, type PointerEvent } from "react";
import { formatAxisMoney, labelStride, monthLabel, niceTicks } from "@/lib/chart-scale";
import { formatAmount, type CurrencyCode } from "@/lib/money";
import { Tooltip, useElementWidth } from "./shared";

export interface LinePoint {
  month: string;
  value: number;
}

const HEIGHT = 240;
const M = { top: 24, right: 16, bottom: 28, left: 64 };

/**
 * One series over time: a 2px line with a 10% area wash, an end dot with a
 * 2px surface ring, and the latest value labelled at the end. A crosshair
 * snaps to the nearest month, so the reader aims at a date, not at a line.
 */
export function LineChart({ points, currency, seriesName, ariaLabel }: { points: LinePoint[]; currency: CurrencyCode; seriesName: string; ariaLabel: string }) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);

  const values = points.map((p) => p.value);
  const ticks = niceTicks(Math.min(...values, 0), Math.max(...values, 0));
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const scaleMax = Math.max(Math.abs(lo), Math.abs(hi));
  const plotW = Math.max(0, width - M.left - M.right);
  const plotH = HEIGHT - M.top - M.bottom;
  const step = points.length > 1 ? plotW / (points.length - 1) : 0;
  const x = (i: number) => M.left + (points.length > 1 ? i * step : plotW / 2);
  const y = (v: number) => M.top + plotH - ((v - lo) / (hi - lo)) * plotH;
  const stride = labelStride(points.length, plotW);

  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i)},${y(p.value)}`).join("");
  const area = points.length > 0 ? `${line}L${x(points.length - 1)},${y(0)}L${x(0)},${y(0)}Z` : "";
  const lastIndex = points.length - 1;

  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - box.left;
    setActive(Math.max(0, Math.min(lastIndex, Math.round(points.length > 1 ? px / step : 0))));
  };

  return (
    <div ref={ref} className="relative" style={{ height: HEIGHT }}>
      {width > 0 && points.length > 0 && (
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={ariaLabel}
          className="block overflow-visible outline-none"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") setActive((a) => Math.max(0, (a ?? lastIndex + 1) - 1));
            if (e.key === "ArrowRight") setActive((a) => Math.min(lastIndex, (a ?? -1) + 1));
          }}
          onFocus={() => setActive((a) => a ?? lastIndex)}
          onBlur={() => setActive(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--viz-axis)" : "var(--viz-grid)"} strokeWidth={1} />
              <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--viz-muted)" className="tabular-nums">
                {formatAxisMoney(t, currency, scaleMax)}
              </text>
            </g>
          ))}
          {points.map(
            (p, i) =>
              (i % stride === 0 || i === lastIndex) && (
                <text key={p.month} x={x(i)} y={HEIGHT - 8} textAnchor="middle" fontSize={11} fill="var(--viz-muted)">
                  {monthLabel(p.month, i === 0 || p.month.endsWith("-01"))}
                </text>
              ),
          )}

          <path d={area} fill="var(--viz-series-1)" opacity={0.1} />
          <path d={line} fill="none" stroke="var(--viz-series-1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

          {active !== null && (
            <>
              <line x1={x(active)} x2={x(active)} y1={M.top} y2={M.top + plotH} stroke="var(--viz-axis)" strokeWidth={1} />
              <circle cx={x(active)} cy={y(points[active].value)} r={4} fill="var(--viz-series-1)" stroke="var(--viz-surface)" strokeWidth={2} />
            </>
          )}

          {/* End dot with a surface ring, and the latest value as the one direct label. */}
          <circle cx={x(lastIndex)} cy={y(points[lastIndex].value)} r={4} fill="var(--viz-series-1)" stroke="var(--viz-surface)" strokeWidth={2} />
          <text x={x(lastIndex)} y={y(points[lastIndex].value) - 10} textAnchor="end" fontSize={11} fontWeight={600} fill="var(--viz-text-1)">
            {formatAmount(points[lastIndex].value, currency)}
          </text>

          <rect x={M.left} y={M.top} width={plotW} height={plotH} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setActive(null)} />
        </svg>
      )}
      {active !== null && points[active] && (
        <Tooltip
          x={x(active)}
          y={y(points[active].value)}
          containerWidth={width}
          title={monthLabel(points[active].month, true)}
          rows={[{ key: "v", label: seriesName, value: formatAmount(points[active].value, currency) }]}
        />
      )}
    </div>
  );
}
