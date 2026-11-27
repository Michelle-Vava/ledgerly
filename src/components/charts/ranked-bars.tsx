"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatAmount, type CurrencyCode } from "@/lib/money";
import { Tooltip, hBarPath, useElementWidth } from "./shared";

export interface RankedRow {
  key: string;
  label: string;
  value: number;
  /** Share of the whole, 0–1, shown in the tooltip. */
  share: number;
  /** Where clicking the bar goes (e.g. the matching transactions). */
  href?: string;
}

const ROW = 30;
const THICKNESS = 16;
const LABEL_W = 150;
const VALUE_W = 84;

/**
 * Ranked horizontal bars: one series, so every bar is the same colour
 * (length already shows size; shading by size would say it twice).
 * Values sit at the bar tips; names on the left in text colour.
 */
export function RankedBars({ rows, currency, ariaLabel }: { rows: RankedRow[]; currency: CurrencyCode; ariaLabel: string }) {
  const router = useRouter();
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const height = rows.length * ROW;
  const max = Math.max(1, ...rows.map((r) => r.value));
  const plotW = Math.max(0, width - LABEL_W - VALUE_W);
  const end = (v: number) => LABEL_W + (v / max) * plotW;

  if (rows.length === 0) return <p className="py-8 text-center text-sm" style={{ color: "var(--viz-text-2)" }}>No spending in this period.</p>;

  return (
    <div ref={ref} className="relative" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel} className="block">
          <line x1={LABEL_W} x2={LABEL_W} y1={0} y2={height} stroke="var(--viz-axis)" strokeWidth={1} />
          {rows.map((r, i) => {
            const top = i * ROW + (ROW - THICKNESS) / 2;
            const open = () => r.href && router.push(r.href);
            return (
              <g
                key={r.key}
                tabIndex={0}
                role={r.href ? "link" : undefined}
                aria-label={`${r.label}: ${formatAmount(r.value, currency)}, ${Math.round(r.share * 100)}%`}
                onPointerEnter={() => setActive(i)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                onClick={open}
                onKeyDown={(e) => e.key === "Enter" && open()}
                className={`outline-none ${r.href ? "cursor-pointer" : ""}`}
              >
                {/* Full-row hit target, well over the 24px minimum. */}
                <rect x={0} y={i * ROW} width={width} height={ROW} fill="transparent" />
                <text x={LABEL_W - 10} y={i * ROW + ROW / 2} dy="0.32em" textAnchor="end" fontSize={12} fill="var(--viz-text-1)">
                  {r.label.length > 22 ? `${r.label.slice(0, 21)}…` : r.label}
                </text>
                <path d={hBarPath(LABEL_W, end(r.value), top, THICKNESS)} fill="var(--viz-series-1)" opacity={active === null || active === i ? 1 : 0.55} />
                <text x={end(r.value) + 6} y={i * ROW + ROW / 2} dy="0.32em" fontSize={11} fill="var(--viz-text-2)" className="tabular-nums">
                  {formatAmount(r.value, currency)}
                </text>
              </g>
            );
          })}
        </svg>
      )}
      {active !== null && rows[active] && (
        <Tooltip
          x={Math.min(end(rows[active].value), width - 40)}
          y={active * ROW}
          containerWidth={width}
          title={rows[active].label}
          rows={[
            { key: "v", label: "spent", value: formatAmount(rows[active].value, currency) },
            { key: "s", label: "of all spending", value: `${Math.round(rows[active].share * 100)}%` },
          ]}
        />
      )}
    </div>
  );
}
