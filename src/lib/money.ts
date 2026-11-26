/**
 * Money is stored as an integer number of minor units (cents for USD,
 * yen for JPY, fils for KWD). Never store or add money as floating point:
 * 0.1 + 0.2 !== 0.3, and those errors add up across thousands of rows.
 */

export interface CurrencyInfo {
  code: string;
  /** Number of digits after the decimal point. */
  decimals: number;
  symbol: string;
  name: string;
}

export const CURRENCIES = {
  USD: { code: "USD", decimals: 2, symbol: "$", name: "US Dollar" },
  CAD: { code: "CAD", decimals: 2, symbol: "CA$", name: "Canadian Dollar" },
  EUR: { code: "EUR", decimals: 2, symbol: "€", name: "Euro" },
  GBP: { code: "GBP", decimals: 2, symbol: "£", name: "British Pound" },
  BRL: { code: "BRL", decimals: 2, symbol: "R$", name: "Brazilian Real" },
  CHF: { code: "CHF", decimals: 2, symbol: "CHF", name: "Swiss Franc" },
  JPY: { code: "JPY", decimals: 0, symbol: "¥", name: "Japanese Yen" },
  KWD: { code: "KWD", decimals: 3, symbol: "KD", name: "Kuwaiti Dinar" },
} as const satisfies Record<string, CurrencyInfo>;

export type CurrencyCode = keyof typeof CURRENCIES;

export function isCurrencyCode(value: string): value is CurrencyCode {
  return Object.prototype.hasOwnProperty.call(CURRENCIES, value);
}

export function currencyInfo(code: CurrencyCode): CurrencyInfo {
  return CURRENCIES[code];
}

/** Throws if `value` is not a safe integer amount of minor units. */
export function assertMinor(value: number, label = "amount"): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be a safe integer of minor units, got ${value}`);
  }
}

export function sumMinor(values: Iterable<number>): number {
  let total = 0;
  for (const v of values) {
    assertMinor(v);
    total += v;
  }
  assertMinor(total, "total");
  return total;
}

export interface ParseAmountOptions {
  /** Character used as the decimal point in the input. Defaults to ".". */
  decimalSeparator?: "." | ",";
}

/**
 * Parses user or bank input into minor units without ever going through
 * floating point. Accepts currency symbols, thousands separators, a leading
 * or trailing minus sign, and accounting-style parentheses for negatives.
 *
 * Returns null when the input is empty or not a valid amount, including
 * when it has more decimal places than the currency allows (other than
 * trailing zeros). Rounding silently would hide data errors.
 *
 *   parseAmount("$1,234.56", "USD")  -> 123456
 *   parseAmount("(12.30)", "USD")    -> -1230
 *   parseAmount("1.234,5", "EUR", { decimalSeparator: "," }) -> 123450
 */
export function parseAmount(
  input: string,
  currency: CurrencyCode,
  options: ParseAmountOptions = {},
): number | null {
  const decimals = CURRENCIES[currency].decimals;
  const decimalSeparator = options.decimalSeparator ?? ".";
  const groupSeparator = decimalSeparator === "." ? "," : ".";

  // Drop currency symbols, codes and anything else that is not part of a number.
  let s = input.replace(/[^\d.,'\s()+\-−]/g, "").replace(/−/g, "-").trim();
  if (s === "") return null;

  let negative = false;
  if (s.startsWith("(") && s.endsWith(")")) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  if (s.endsWith("-")) {
    negative = !negative;
    s = s.slice(0, -1).trim();
  }
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1).trim();
  } else if (s.startsWith("+")) {
    s = s.slice(1).trim();
  }

  // Thousands separators: spaces, apostrophes (Swiss style) and the group
  // character. They must sit between real groups of three digits, so a
  // mistyped "1,23" is rejected instead of quietly becoming 123.
  s = s.replace(/[\s']/g, groupSeparator);
  if (/[^\d.,]/.test(s)) return null;

  const parts = s.split(decimalSeparator);
  if (parts.length > 2) return null;
  let intPart = parts[0];
  let fracPart = parts[1] ?? "";
  if (intPart.includes(groupSeparator)) {
    const grouped = new RegExp(`^\\d{1,3}(\\${groupSeparator}\\d{3})+$`);
    if (!grouped.test(intPart)) return null;
    intPart = intPart.split(groupSeparator).join("");
  }
  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(fracPart)) return null;
  if (intPart === "" && fracPart === "") return null;

  if (fracPart.length > decimals) {
    const extra = fracPart.slice(decimals);
    if (!/^0+$/.test(extra)) return null;
    fracPart = fracPart.slice(0, decimals);
  }

  const scale = BigInt(10) ** BigInt(decimals);
  const whole = BigInt(intPart === "" ? "0" : intPart);
  const frac = decimals === 0 ? BigInt(0) : BigInt(fracPart.padEnd(decimals, "0"));
  let minor = whole * scale + frac;
  if (negative) minor = -minor;

  if (minor > BigInt(Number.MAX_SAFE_INTEGER) || minor < BigInt(Number.MIN_SAFE_INTEGER)) {
    return null;
  }
  const result = Number(minor);
  return Object.is(result, -0) ? 0 : result;
}

/**
 * Exact decimal string for export and storage, e.g. -1230 USD -> "-12.30".
 * Uses no locale formatting, so it is safe to write into CSV files.
 */
export function toDecimalString(minor: number, currency: CurrencyCode): string {
  assertMinor(minor);
  const decimals = CURRENCIES[currency].decimals;
  const negative = minor < 0;
  const digits = Math.abs(minor).toString().padStart(decimals + 1, "0");
  const intPart = decimals === 0 ? digits : digits.slice(0, -decimals);
  const fracPart = decimals === 0 ? "" : digits.slice(-decimals);
  return `${negative ? "-" : ""}${intPart}${decimals === 0 ? "" : "." + fracPart}`;
}

export interface FormatOptions {
  locale?: string;
  /** Show "+" on positive amounts, useful for income columns. */
  signDisplay?: "auto" | "always" | "exceptZero" | "never";
}

const formatterCache = new Map<string, Intl.NumberFormat>();

/** Human-readable amount for display, e.g. -1230 USD -> "-$12.30". */
export function formatAmount(
  minor: number,
  currency: CurrencyCode,
  options: FormatOptions = {},
): string {
  assertMinor(minor);
  const locale = options.locale ?? "en-US";
  const signDisplay = options.signDisplay ?? "auto";
  const decimals = CURRENCIES[currency].decimals;
  const key = `${locale}|${currency}|${signDisplay}`;
  let formatter = formatterCache.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      signDisplay,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    formatterCache.set(key, formatter);
  }
  // Display only: dividing here is safe because the result is never stored
  // or added. Exact up to about 15 significant digits.
  return formatter.format(minor / 10 ** decimals);
}

/**
 * Splits `total` into parts proportional to `weights` without losing or
 * inventing a single minor unit. Leftover units go to the parts with the
 * largest remainders (ties go to the earlier part), so the result always
 * sums exactly to `total`.
 *
 *   allocate(1000, [1, 1, 1]) -> [334, 333, 333]
 *   allocate(-500, [3, 1])    -> [-375, -125]
 */
export function allocate(total: number, weights: readonly number[]): number[] {
  assertMinor(total, "total");
  if (weights.length === 0) throw new RangeError("allocate needs at least one weight");
  for (const w of weights) {
    if (!Number.isSafeInteger(w) || w < 0) {
      throw new RangeError(`weights must be non-negative integers, got ${w}`);
    }
  }
  const big = weights.map((w) => BigInt(w));
  const weightSum = big.reduce((a, b) => a + b, BigInt(0));
  if (weightSum === BigInt(0)) throw new RangeError("weights must not all be zero");

  const negative = total < 0;
  const absTotal = BigInt(Math.abs(total));
  const shares = big.map((w) => (absTotal * w) / weightSum);
  const remainders = big.map((w) => (absTotal * w) % weightSum);
  let leftover = absTotal - shares.reduce((a, b) => a + b, BigInt(0));

  const order = remainders
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (const { i } of order) {
    if (leftover === BigInt(0)) break;
    shares[i] += BigInt(1);
    leftover -= BigInt(1);
  }

  return shares.map((s) => {
    const n = Number(s);
    return negative && n !== 0 ? -n : n;
  });
}

/** Splits `total` into `parts` near-equal amounts that sum exactly to `total`. */
export function splitEvenly(total: number, parts: number): number[] {
  if (!Number.isSafeInteger(parts) || parts < 1) {
    throw new RangeError(`parts must be a positive integer, got ${parts}`);
  }
  return allocate(total, new Array<number>(parts).fill(1));
}
