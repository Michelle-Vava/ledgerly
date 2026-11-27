/**
 * Axis helpers for the charts: "nice" tick values and money labels.
 * Kept separate from the chart components so they are unit-tested.
 */
import { CURRENCIES, type CurrencyCode } from "./money";

/** Rounds a raw step up to 1, 2, 2.5 or 5 times a power of ten. */
export function niceStep(raw: number): number {
  if (!(raw > 0) || !Number.isFinite(raw)) return 1;
  const exponent = Math.floor(Math.log10(raw));
  const base = 10 ** exponent;
  const fraction = raw / base;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * base;
}

/**
 * About `count` evenly spaced, round tick values covering [min, max].
 * Zero is always included, because bars and areas grow from it and a
 * baseline that isn't zero exaggerates differences.
 */
export function niceTicks(min: number, max: number, count = 4): number[] {
  const lo = Math.min(0, min);
  const hi = Math.max(0, max);
  if (lo === hi) return [0, 1];
  const step = niceStep((hi - lo) / count);
  const start = Math.floor(lo / step) * step;
  const end = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

/**
 * Money for an axis tick, from minor units: full under 10,000 major units
 * ($2,500), compact from there ($25K, $1.2M). Pass the largest absolute value
 * on the axis as `scaleMax` so one axis uses one style throughout.
 */
export function formatAxisMoney(minor: number, currency: CurrencyCode, scaleMax: number): string {
  const unit = 10 ** CURRENCIES[currency].decimals;
  const compact = Math.abs(scaleMax) / unit >= 10_000;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    notation: compact ? "compact" : "standard",
    // Set both: a maximum below the currency's default minimum (2 for USD)
    // throws in some JavaScript engines.
    minimumFractionDigits: 0,
    maximumFractionDigits: compact ? 1 : 0,
  }).format(minor / unit);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-01" -> "Jan 2026" when `withYear`, else "Jan". */
export function monthLabel(month: string, withYear: boolean): string {
  const [y, m] = month.split("-").map(Number);
  return withYear ? `${MONTHS[m - 1]} ${y}` : MONTHS[m - 1];
}

/** Show every k-th x label so they never collide; `minGap` is pixels per label. */
export function labelStride(count: number, width: number, minGap = 44): number {
  if (count <= 0 || width <= 0) return 1;
  return Math.max(1, Math.ceil((count * minGap) / width));
}
