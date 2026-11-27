/**
 * Turning a bank's CSV export into ledger transactions.
 *
 * Every function here is pure, so the browser preview and the server's
 * final check run exactly the same logic, and the server never trusts the
 * preview it was sent.
 */
import { diffDays, formatISODate, isISODate, type ISODate } from "@/lib/dates";
import { parseAmount, type CurrencyCode } from "@/lib/money";
import type { Transaction } from "./types";

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 20_000;

/* ---------- Mapping ---------- */

export const DATE_FORMATS = ["YYYY-MM-DD", "MM/DD/YYYY", "DD/MM/YYYY", "DD.MM.YYYY", "YYYY/MM/DD", "MM/DD/YY", "DD/MM/YY"] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

export interface ImportMapping {
  delimiter: string;
  hasHeader: boolean;
  dateColumn: number;
  dateFormat: DateFormat;
  /** One signed amount column, or separate money-out / money-in columns. */
  amountMode: "single" | "split";
  amountColumn: number;
  debitColumn: number;
  creditColumn: number;
  /** For exports where purchases are positive (common for credit cards). */
  invertSign: boolean;
  decimalSeparator: "." | ",";
  payeeColumn: number;
  /** -1 for none. */
  memoColumn: number;
  cleanPayees: boolean;
}

const HEADER_HINTS: Record<"date" | "amount" | "debit" | "credit" | "payee" | "memo", RegExp> = {
  date: /^(transaction |posting |posted |trans\.? |value |booking )?date$|^date posted$|^datum$|^fecha$/i,
  amount: /^(transaction )?amount( \(.*\))?$|^value$|^betrag$|^importe$/i,
  debit: /^(debit|debits|withdrawal|withdrawals|money out|paid out|outflow|spent)( amount)?$/i,
  credit: /^(credit|credits|deposit|deposits|money in|paid in|inflow|received)( amount)?$/i,
  payee: /^(payee|description|merchant|name|details|transaction description|narrative|counterparty)$/i,
  memo: /^(memo|notes?|reference|ref|comment|category|type)$/i,
};

const findColumn = (header: readonly string[], hint: RegExp, exclude: ReadonlySet<number> = new Set()) =>
  header.findIndex((h, i) => !exclude.has(i) && hint.test(h.trim()));

/**
 * A best guess at the mapping from the file itself. Header names decide when
 * there is a header; otherwise the columns' contents do. People can change
 * any of it before importing.
 */
export function guessMapping(rows: readonly (readonly string[])[], delimiter: string): ImportMapping {
  const first = rows[0] ?? [];
  const hasHeader = first.length > 0 && first.every((cell) => !looksLikeDate(cell) && !looksLikeAmount(cell)) && first.some((c) => /[a-z]/i.test(c));
  const body = hasHeader ? rows.slice(1) : rows;

  let dateColumn = hasHeader ? findColumn(first, HEADER_HINTS.date) : -1;
  if (dateColumn === -1) dateColumn = bestColumn(body, looksLikeDate);

  const used = new Set([dateColumn]);
  let amountColumn = hasHeader ? findColumn(first, HEADER_HINTS.amount, used) : -1;
  const debitColumn = hasHeader ? findColumn(first, HEADER_HINTS.debit, used) : -1;
  const creditColumn = hasHeader ? findColumn(first, HEADER_HINTS.credit, used) : -1;
  const amountMode: "single" | "split" = amountColumn === -1 && debitColumn !== -1 && creditColumn !== -1 ? "split" : "single";
  if (amountMode === "single" && amountColumn === -1) amountColumn = bestColumn(body, looksLikeAmount, used);
  for (const c of [amountColumn, debitColumn, creditColumn]) if (c !== -1) used.add(c);

  let payeeColumn = hasHeader ? findColumn(first, HEADER_HINTS.payee, used) : -1;
  if (payeeColumn === -1) payeeColumn = longestTextColumn(body, used);
  used.add(payeeColumn);
  const memoColumn = hasHeader ? findColumn(first, HEADER_HINTS.memo, used) : -1;

  const amountSamples = body.flatMap((r) => [r[amountColumn], r[debitColumn], r[creditColumn]]).filter((v): v is string => Boolean(v?.trim()));
  const dateSamples = body.map((r) => r[dateColumn]).filter((v): v is string => Boolean(v?.trim()));

  return {
    delimiter,
    hasHeader,
    dateColumn,
    dateFormat: detectDateFormat(dateSamples).format,
    amountMode,
    amountColumn,
    debitColumn,
    creditColumn,
    invertSign: false,
    decimalSeparator: detectDecimalSeparator(amountSamples),
    payeeColumn,
    memoColumn,
    cleanPayees: true,
  };
}

function bestColumn(rows: readonly (readonly string[])[], test: (v: string) => boolean, exclude: ReadonlySet<number> = new Set()): number {
  const width = Math.max(0, ...rows.map((r) => r.length));
  let best = -1;
  let bestScore = 0;
  for (let c = 0; c < width; c++) {
    if (exclude.has(c)) continue;
    const score = rows.filter((r) => r[c] !== undefined && test(r[c])).length;
    if (score > bestScore) [best, bestScore] = [c, score];
  }
  return best;
}

function longestTextColumn(rows: readonly (readonly string[])[], exclude: ReadonlySet<number>): number {
  const width = Math.max(0, ...rows.map((r) => r.length));
  let best = -1;
  let bestLength = -1;
  for (let c = 0; c < width; c++) {
    if (exclude.has(c)) continue;
    const length = rows.reduce((s, r) => s + (/[a-z]/i.test(r[c] ?? "") ? (r[c] ?? "").length : 0), 0);
    if (length > bestLength) [best, bestLength] = [c, length];
  }
  return best;
}

const looksLikeDate = (v: string) => DATE_FORMATS.some((f) => parseDateAs(v, f) !== null);
const looksLikeAmount = (v: string) => /^\s*[-+(]?\s*[$€£¥]?\s*-?\d[\d.,' ]*\)?\s*-?\s*$/.test(v) && /\d/.test(v);

/* ---------- Dates ---------- */

const DATE_PATTERNS: Record<DateFormat, { re: RegExp; order: ["y" | "m" | "d", "y" | "m" | "d", "y" | "m" | "d"] }> = {
  "YYYY-MM-DD": { re: /^(\d{4})-(\d{1,2})-(\d{1,2})$/, order: ["y", "m", "d"] },
  "YYYY/MM/DD": { re: /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/, order: ["y", "m", "d"] },
  "MM/DD/YYYY": { re: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, order: ["m", "d", "y"] },
  "DD/MM/YYYY": { re: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, order: ["d", "m", "y"] },
  "DD.MM.YYYY": { re: /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/, order: ["d", "m", "y"] },
  "MM/DD/YY": { re: /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/, order: ["m", "d", "y"] },
  "DD/MM/YY": { re: /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/, order: ["d", "m", "y"] },
};

/** Parses `value` in exactly `format`, or null. Two-digit years are 2000–2099. */
export function parseDateAs(value: string, format: DateFormat): ISODate | null {
  // Some banks append a time ("2026-11-26 14:03:00"); the calendar day is what matters.
  const v = value.trim().split(/[ T]/)[0];
  const { re, order } = DATE_PATTERNS[format];
  const m = re.exec(v);
  if (!m) return null;
  const parts = { y: 0, m: 0, d: 0 };
  order.forEach((key, i) => (parts[key] = Number(m[i + 1])));
  if (parts.y < 100) parts.y += 2000;
  const iso = `${String(parts.y).padStart(4, "0")}-${String(parts.m).padStart(2, "0")}-${String(parts.d).padStart(2, "0")}`;
  return isISODate(iso) ? formatISODate(parts.y, parts.m, parts.d) : null;
}

/**
 * The format that reads the most samples, so one garbled line in an export
 * doesn't throw detection off. When several formats tie (03/04/2026 could
 * be March 4 or April 3), `ambiguous` is true so the page can ask rather
 * than silently pick one; the US order wins by default. `unreadable` counts
 * samples the chosen format can't read.
 */
export function detectDateFormat(samples: readonly string[]): {
  format: DateFormat;
  ambiguous: boolean;
  matches: DateFormat[];
  unreadable: number;
} {
  const counts = DATE_FORMATS.map((f) => ({ f, n: samples.filter((s) => parseDateAs(s, f) !== null).length }));
  const best = Math.max(0, ...counts.map((c) => c.n));
  const matches = best === 0 ? [] : counts.filter((c) => c.n === best).map((c) => c.f);
  return { format: matches[0] ?? "YYYY-MM-DD", ambiguous: matches.length > 1, matches, unreadable: samples.length - best };
}

/* ---------- Amounts ---------- */

/** "1.234,56" style input means comma decimals; "1,234.56" or "12.30" means point decimals. */
export function detectDecimalSeparator(samples: readonly string[]): "." | "," {
  let comma = 0;
  let point = 0;
  for (const s of samples) {
    const lastComma = s.lastIndexOf(",");
    const lastPoint = s.lastIndexOf(".");
    // The separator that comes last, followed by 1–2 digits, is the decimal one.
    if (lastComma > lastPoint && /,\d{1,2}\)?\s*-?$/.test(s.trim())) comma++;
    else if (lastPoint > lastComma && /\.\d{1,3}\)?\s*-?$/.test(s.trim())) point++;
  }
  return comma > point ? "," : ".";
}

/* ---------- Payees ---------- */

const NOISE_PREFIXES =
  /^(pos( purchase| debit)?|debit card purchase|card purchase|purchase|checkcard( \d+)?|visa (debit|purchase)|ach (debit|credit)|recurring payment|preauthorized debit|online payment|direct debit|sq \*|tst\* ?|pp\*|paypal \*)\s*/i;

/**
 * Tidies a bank description into a payee people recognise:
 * "POS PURCHASE CORNER PANTRY #1234 SPRINGFIELD" stays recognisable as
 * "Corner Pantry Springfield". Removes card-network prefixes, store numbers
 * and long reference numbers, and fixes ALL CAPS.
 */
export function cleanPayee(raw: string): string {
  let s = raw.replace(/\s+/g, " ").trim();
  for (let i = 0; i < 3; i++) s = s.replace(NOISE_PREFIXES, "");
  s = s
    .replace(/\s*#\s*\d+/g, "") // store numbers: #1234
    .replace(/\b(x{2,}|\*{2,})\d{2,}\b/gi, "") // masked card numbers: XXXX1234
    .replace(/\b\d{5,}\b/g, "") // long reference numbers
    .replace(/\b\d{2}\/\d{2}\b/g, "") // embedded dates: 11/26
    .replace(/\s+/g, " ")
    .replace(/[\s\-*,.]+$/, "")
    .trim();
  if (s === "") return raw.trim();
  const letters = s.replace(/[^a-z]/gi, "");
  // Fix SHOUTING, but leave very short names alone: "BP", "CVS" and "H&M"
  // are brands written in capitals, not shouting.
  if (letters.length > 3 && letters === letters.toUpperCase()) {
    s = s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase());
  }
  return s;
}

/* ---------- Rows ---------- */

export interface ParsedRow {
  /** 1-based line in the file, as a spreadsheet would show it. */
  line: number;
  date: ISODate;
  amount: number;
  payee: string;
  memo: string;
}

export interface RowError {
  line: number;
  error: string;
}

export function parseRows(
  rows: readonly (readonly string[])[],
  mapping: ImportMapping,
  currency: CurrencyCode,
): { rows: ParsedRow[]; errors: RowError[] } {
  const parsed: ParsedRow[] = [];
  const errors: RowError[] = [];
  const offset = mapping.hasHeader ? 2 : 1;
  const body = mapping.hasHeader ? rows.slice(1) : rows;
  const money = (v: string | undefined) => (v === undefined || v.trim() === "" ? 0 : parseAmount(v, currency, { decimalSeparator: mapping.decimalSeparator }));

  body.forEach((cells, i) => {
    const line = i + offset;
    if (cells.every((c) => c.trim() === "")) return;

    const date = parseDateAs(cells[mapping.dateColumn] ?? "", mapping.dateFormat);
    if (!date) {
      errors.push({ line, error: `Date “${cells[mapping.dateColumn] ?? ""}” doesn't match ${mapping.dateFormat}.` });
      return;
    }

    let amount: number | null;
    if (mapping.amountMode === "split") {
      const out = money(cells[mapping.debitColumn]);
      const into = money(cells[mapping.creditColumn]);
      // Some banks write debits as negative numbers already; treat both as money out.
      amount = out === null || into === null ? null : Math.abs(into) - Math.abs(out);
    } else {
      amount = money(cells[mapping.amountColumn]);
    }
    if (amount === null) {
      const raw = mapping.amountMode === "split" ? `${cells[mapping.debitColumn] ?? ""} / ${cells[mapping.creditColumn] ?? ""}` : (cells[mapping.amountColumn] ?? "");
      errors.push({ line, error: `Amount “${raw}” isn't a number.` });
      return;
    }
    if (amount === 0) {
      errors.push({ line, error: "Amount is zero." });
      return;
    }
    if (mapping.invertSign) amount = -amount;

    const rawPayee = (cells[mapping.payeeColumn] ?? "").trim();
    const payee = (mapping.cleanPayees ? cleanPayee(rawPayee) : rawPayee).slice(0, 200);
    if (payee === "") {
      errors.push({ line, error: "Payee/description is empty." });
      return;
    }
    const memo = mapping.memoColumn >= 0 ? (cells[mapping.memoColumn] ?? "").trim().slice(0, 500) : "";
    // Keep the bank's original wording somewhere when it was cleaned up.
    const finalMemo = mapping.cleanPayees && payee !== rawPayee && memo === "" ? rawPayee : memo;
    parsed.push({ line, date, amount, payee, memo: finalMemo });
  });
  return { rows: parsed, errors };
}

/* ---------- Duplicates ---------- */

export const DUPLICATE_WINDOW_DAYS = 3;

const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3));

function similarPayees(a: string, b: string): boolean {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  if (x.includes(y) || y.includes(x)) return true;
  const wa = words(a);
  for (const w of words(b)) if (wa.has(w)) return true;
  return false;
}

/**
 * Pairs imported rows with transactions already in the account. A match
 * needs the exact amount, a date within a few days (posting dates drift),
 * and a payee that shares a word. Each existing transaction can only be
 * claimed once, so two identical coffees on the same day in the file
 * against one already in the ledger gives one duplicate and one new row.
 */
export function findDuplicates(rows: readonly ParsedRow[], existing: readonly Transaction[]): Map<number, Transaction> {
  const byAmount = new Map<number, Transaction[]>();
  for (const tx of existing) byAmount.set(tx.amount, [...(byAmount.get(tx.amount) ?? []), tx]);
  const claimed = new Set<string>();
  const result = new Map<number, Transaction>();

  // Closest dates first, so the best pairs are made before weaker ones.
  const candidates: { line: number; tx: Transaction; distance: number }[] = [];
  for (const row of rows) {
    for (const tx of byAmount.get(row.amount) ?? []) {
      const distance = Math.abs(diffDays(row.date, tx.date));
      if (distance <= DUPLICATE_WINDOW_DAYS && similarPayees(row.payee, tx.payee)) candidates.push({ line: row.line, tx, distance });
    }
  }
  candidates.sort((a, b) => a.distance - b.distance || a.line - b.line);
  for (const c of candidates) {
    if (result.has(c.line) || claimed.has(c.tx.id)) continue;
    result.set(c.line, c.tx);
    claimed.add(c.tx.id);
  }
  return result;
}

/* ---------- Building transactions ---------- */

export function toTransactions(
  rows: readonly ParsedRow[],
  accountId: string,
  ids: { newId: () => string; now: string },
  categorize: (tx: Transaction, row: ParsedRow) => string | null,
): Transaction[] {
  return rows.map((row) => {
    const tx: Transaction = {
      id: ids.newId(),
      accountId,
      date: row.date,
      amount: row.amount,
      payee: row.payee,
      memo: row.memo,
      categoryId: null,
      splits: [],
      status: "cleared",
      transferGroupId: null,
      createdAt: ids.now,
    };
    return { ...tx, categoryId: categorize(tx, row) };
  });
}

/** Mappings are stored as JSON; anything malformed falls back to null. */
export function parseStoredMapping(json: string | null | undefined): ImportMapping | null {
  if (!json) return null;
  try {
    const m = JSON.parse(json) as Partial<ImportMapping>;
    const ints = ["dateColumn", "amountColumn", "debitColumn", "creditColumn", "payeeColumn", "memoColumn"] as const;
    if (!ints.every((k) => Number.isInteger(m[k]))) return null;
    if (!DATE_FORMATS.includes(m.dateFormat as DateFormat)) return null;
    if (m.amountMode !== "single" && m.amountMode !== "split") return null;
    if (m.decimalSeparator !== "." && m.decimalSeparator !== ",") return null;
    if (typeof m.delimiter !== "string" || m.delimiter.length !== 1) return null;
    return {
      ...(m as ImportMapping),
      hasHeader: Boolean(m.hasHeader),
      invertSign: Boolean(m.invertSign),
      cleanPayees: m.cleanPayees !== false,
    };
  } catch {
    return null;
  }
}
