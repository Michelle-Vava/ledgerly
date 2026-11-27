"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

/**
 * The rendered width of an element, kept current with ResizeObserver.
 * Charts draw at real pixel sizes rather than scaling a viewBox, so text
 * and 2px lines stay crisp at every width.
 */
export function useElementWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

export interface TooltipRow {
  key: string;
  /** CSS colour (a token) for the short line key; omitted for single-series charts. */
  color?: string;
  label: string;
  value: string;
}

/**
 * Hover/focus readout. Values lead (strong), names follow. Rows are keyed with
 * a short line in the series colour, not a filled box. Text is rendered by
 * React, which escapes it, so names from imported CSVs can't inject markup.
 */
export function Tooltip({ x, y, containerWidth, title, rows }: { x: number; y: number; containerWidth: number; title: string; rows: TooltipRow[] }) {
  const flip = x > containerWidth - 180;
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 min-w-40 rounded-md border px-3 py-2 text-xs shadow-sm"
      style={{
        left: flip ? undefined : x + 12,
        right: flip ? containerWidth - x + 12 : undefined,
        top: Math.max(0, y - 12),
        background: "var(--viz-surface)",
        borderColor: "var(--viz-border)",
        color: "var(--viz-text-2)",
      }}
    >
      <div className="mb-1" style={{ color: "var(--viz-text-2)" }}>
        {title}
      </div>
      {rows.map((r) => (
        <div key={r.key} className="flex items-center gap-2">
          {r.color && <span aria-hidden className="inline-block h-0.5 w-3 rounded" style={{ background: r.color }} />}
          <span className="font-semibold tabular-nums" style={{ color: "var(--viz-text-1)" }}>
            {r.value}
          </span>
          <span>{r.label}</span>
        </div>
      ))}
    </div>
  );
}

export interface LegendItem {
  name: string;
  color: string;
  shape: "rect" | "line";
}

/** Always shown for two or more series; mirrors the mark (rect for bars, line for lines). */
export function Legend({ items }: { items: LegendItem[] }) {
  return (
    <ul className="flex flex-wrap gap-4 text-xs" style={{ color: "var(--viz-text-2)" }}>
      {items.map((i) => (
        <li key={i.name} className="flex items-center gap-1.5">
          <span aria-hidden className={i.shape === "rect" ? "inline-block h-2.5 w-2.5 rounded-sm" : "inline-block h-0.5 w-3.5 rounded"} style={{ background: i.color }} />
          {i.name}
        </li>
      ))}
    </ul>
  );
}

/**
 * A chart card: title, optional subtitle, the chart, and its table twin.
 * The table is the accessible equivalent of the chart and the place every
 * value can be read without hovering.
 */
export function ChartCard({ title, subtitle, children, table }: { title: string; subtitle?: string; children: ReactNode; table: ReactNode }) {
  return (
    <section className="viz-root rounded-lg border p-4" style={{ background: "var(--viz-surface)", borderColor: "var(--viz-border)" }}>
      <h2 className="text-sm font-semibold" style={{ color: "var(--viz-text-1)" }}>
        {title}
      </h2>
      {subtitle && (
        <p className="mt-0.5 text-xs" style={{ color: "var(--viz-text-2)" }}>
          {subtitle}
        </p>
      )}
      <div className="mt-3">{children}</div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-xs" style={{ color: "var(--viz-text-2)" }}>
          Show as table
        </summary>
        <div className="mt-2 max-h-80 overflow-auto">{table}</div>
      </details>
    </section>
  );
}

/** Bar path with a rounded data end (radius 4) and a square base, either direction. */
export function barPath(x: number, base: number, end: number, width: number, radius = 4): string {
  const h = Math.abs(end - base);
  if (h < 0.5 || width <= 0) return "";
  const r = Math.min(radius, width / 2, h);
  if (end < base) {
    return `M${x},${base}V${end + r}Q${x},${end} ${x + r},${end}H${x + width - r}Q${x + width},${end} ${x + width},${end + r}V${base}Z`;
  }
  return `M${x},${base}V${end - r}Q${x},${end} ${x + r},${end}H${x + width - r}Q${x + width},${end} ${x + width},${end - r}V${base}Z`;
}

/** Horizontal bar: square at the left baseline, rounded at the right data end. */
export function hBarPath(base: number, end: number, y: number, thickness: number, radius = 4): string {
  const w = end - base;
  if (w < 0.5) return "";
  const r = Math.min(radius, thickness / 2, w);
  return `M${base},${y}H${end - r}Q${end},${y} ${end},${y + r}V${y + thickness - r}Q${end},${y + thickness} ${end - r},${y + thickness}H${base}Z`;
}
