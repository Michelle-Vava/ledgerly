/**
 * The JSON backup format: everything needed to rebuild a ledger.
 *
 * Restoring reads a file that may have been edited by hand or come from
 * elsewhere, so every record is checked field by field and rebuilt with
 * only the known fields. Ledger rules (splits add up, transfers have two
 * sides, references exist) are then enforced again by the database layer.
 */
import { isISODate } from "@/lib/dates";
import { isCurrencyCode } from "@/lib/money";
import type { Budget } from "./budgets";
import { HORIZONS, parseChanges, type Change } from "./scenario";
import {
  ACCOUNT_TYPES,
  RECURRENCE_UNITS,
  RULE_DIRECTIONS,
  RULE_FIELDS,
  RULE_OPERATORS,
  SCHEDULE_KINDS,
  WEEKEND_RULES,
  type Account,
  type Category,
  type CategoryRule,
  type RecurringSchedule,
  type Split,
  type Transaction,
} from "./types";

export const BACKUP_FORMAT = "ledgerly-backup";
export const BACKUP_VERSION = 1;

export interface BackupData {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  rules: CategoryRule[];
  budgets: Budget[];
  rolloverCategoryIds: string[];
  schedules: RecurringSchedule[];
  settings: Record<string, string>;
  /** Saved what-if scenarios. Optional: backups made before scenarios existed don't have them. */
  scenarios?: ScenarioBackup[];
}

export interface ScenarioBackup {
  id: string;
  name: string;
  horizonMonths: number;
  changes: Change[];
  createdAt: string;
  updatedAt: string;
}

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  data: BackupData;
}

export function makeBackup(data: BackupData, exportedAt: string): Backup {
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt, data };
}

/* ---------- Field checks ---------- */

type Check = (v: unknown) => boolean;
const str: Check = (v) => typeof v === "string";
const nonEmpty: Check = (v) => typeof v === "string" && v.trim() !== "";
const nullableStr: Check = (v) => v === null || typeof v === "string";
const int: Check = (v) => typeof v === "number" && Number.isSafeInteger(v);
const positiveInt: Check = (v) => int(v) && (v as number) > 0;
const nonNegativeInt: Check = (v) => int(v) && (v as number) >= 0;
const bool: Check = (v) => typeof v === "boolean";
const date: Check = (v) => isISODate(v);
const nullableDate: Check = (v) => v === null || isISODate(v);
const oneOf =
  (values: readonly unknown[]): Check =>
  (v) =>
    values.includes(v);
const month: Check = (v) => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const color: Check = (v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
const currency: Check = (v) => typeof v === "string" && isCurrencyCode(v);

const SPLIT: Record<keyof Split, Check> = { categoryId: nonEmpty, amount: int, memo: str };
const splits: Check = (v) => Array.isArray(v) && v.every((s) => isRecord(s) && Object.entries(SPLIT).every(([k, check]) => check(s[k])));

const SHAPES = {
  accounts: {
    id: nonEmpty,
    name: nonEmpty,
    type: oneOf(ACCOUNT_TYPES),
    currency,
    openingBalance: int,
    openingDate: date,
    institution: nullableStr,
    archived: bool,
    createdAt: str,
  },
  categories: { id: nonEmpty, name: nonEmpty, group: nonEmpty, kind: oneOf(["income", "expense"]), color, archived: bool },
  transactions: {
    id: nonEmpty,
    accountId: nonEmpty,
    date,
    amount: int,
    payee: str,
    memo: str,
    categoryId: nullableStr,
    splits,
    status: oneOf(["pending", "cleared", "reconciled"]),
    transferGroupId: nullableStr,
    createdAt: str,
  },
  rules: {
    id: nonEmpty,
    field: oneOf(RULE_FIELDS),
    operator: oneOf(RULE_OPERATORS),
    pattern: nonEmpty,
    caseSensitive: bool,
    direction: oneOf(RULE_DIRECTIONS),
    accountId: nullableStr,
    categoryId: nonEmpty,
    priority: int,
    enabled: bool,
    createdAt: str,
  },
  budgets: { month, categoryId: nonEmpty, amount: nonNegativeInt },
  schedules: {
    id: nonEmpty,
    name: nonEmpty,
    kind: oneOf(SCHEDULE_KINDS),
    accountId: nonEmpty,
    toAccountId: nullableStr,
    amount: positiveInt,
    categoryId: nullableStr,
    memo: str,
    unit: oneOf(RECURRENCE_UNITS),
    interval: positiveInt,
    startDate: date,
    endDate: nullableDate,
    weekendRule: oneOf(WEEKEND_RULES),
    nextIndex: nonNegativeInt,
    createdAt: str,
  },
  scenarios: {
    id: nonEmpty,
    name: nonEmpty,
    horizonMonths: oneOf(HORIZONS),
    // Each change is checked by the scenario engine's own rules (see readScenarios).
    changes: (v) => Array.isArray(v) && parseChanges(JSON.stringify(v)).length === v.length,
    createdAt: str,
    updatedAt: str,
  },
} as const satisfies Record<string, Record<string, Check>>;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Checks a list of records and rebuilds each with only the known fields. */
function readList<T>(name: string, value: unknown, shape: Record<string, Check>, problems: string[]): T[] {
  if (!Array.isArray(value)) {
    problems.push(`“${name}” is missing or not a list.`);
    return [];
  }
  const out: T[] = [];
  value.forEach((item, i) => {
    if (!isRecord(item)) {
      problems.push(`${name}[${i}] is not an object.`);
      return;
    }
    const bad = Object.entries(shape)
      .filter(([key, check]) => !check(item[key]))
      .map(([key]) => key);
    if (bad.length > 0) {
      problems.push(`${name}[${i}]${typeof item.id === "string" ? ` (${item.id})` : ""}: invalid ${bad.join(", ")}.`);
      return;
    }
    const clean: Record<string, unknown> = {};
    for (const key of Object.keys(shape)) clean[key] = item[key];
    if (name === "transactions") {
      clean.splits = (item.splits as Record<string, unknown>[]).map((s) => ({ categoryId: s.categoryId, amount: s.amount, memo: s.memo }));
    }
    if (name === "scenarios") clean.changes = parseChanges(JSON.stringify(item.changes));
    out.push(clean as T);
  });
  return out;
}

export const MAX_BACKUP_BYTES = 50 * 1024 * 1024;

/** Parses and checks a backup file. Problems are listed (the first 10) rather than thrown. */
export function parseBackup(json: string): { ok: true; backup: Backup } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, error: "This file isn't valid JSON." };
  }
  if (!isRecord(raw) || raw.format !== BACKUP_FORMAT) return { ok: false, error: "This isn't a Ledgerly backup file." };
  if (raw.version !== BACKUP_VERSION) return { ok: false, error: `Backup version ${String(raw.version)} isn't supported by this version of Ledgerly.` };
  if (!isRecord(raw.data)) return { ok: false, error: "The backup has no data section." };

  const d = raw.data;
  const problems: string[] = [];
  const data: BackupData = {
    accounts: readList<Account>("accounts", d.accounts, SHAPES.accounts, problems),
    categories: readList<Category>("categories", d.categories, SHAPES.categories, problems),
    transactions: readList<Transaction>("transactions", d.transactions, SHAPES.transactions, problems),
    rules: readList<CategoryRule>("rules", d.rules, SHAPES.rules, problems),
    budgets: readList<Budget>("budgets", d.budgets, SHAPES.budgets, problems),
    rolloverCategoryIds: Array.isArray(d.rolloverCategoryIds) && d.rolloverCategoryIds.every(nonEmpty) ? (d.rolloverCategoryIds as string[]) : (problems.push("“rolloverCategoryIds” is not a list of ids."), []),
    schedules: readList<RecurringSchedule>("schedules", d.schedules, SHAPES.schedules, problems),
    settings: isRecord(d.settings) && Object.values(d.settings).every(str) ? { ...(d.settings as Record<string, string>) } : (problems.push("“settings” is not a map of text values."), {}),
    scenarios: d.scenarios === undefined ? [] : readList<ScenarioBackup>("scenarios", d.scenarios, SHAPES.scenarios, problems),
  };

  for (const [name, list] of [
    ["accounts", data.accounts],
    ["categories", data.categories],
    ["transactions", data.transactions],
    ["rules", data.rules],
    ["schedules", data.schedules],
    ["scenarios", data.scenarios ?? []],
  ] as const) {
    const ids = list.map((r) => r.id);
    const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
    if (dupes.length > 0) problems.push(`${name} has duplicate ids: ${[...new Set(dupes)].slice(0, 3).join(", ")}.`);
  }

  if (problems.length > 0) {
    const more = problems.length > 10 ? ` …and ${problems.length - 10} more.` : "";
    return { ok: false, error: `The backup has problems: ${problems.slice(0, 10).join(" ")}${more}` };
  }
  return { ok: true, backup: { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: typeof raw.exportedAt === "string" ? raw.exportedAt : "", data } };
}
