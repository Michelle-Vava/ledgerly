/**
 * Database schema. Mirrors the domain types in src/domain/types.ts.
 *
 * Conventions:
 * - Money is INTEGER minor units, never REAL.
 * - Calendar dates are TEXT "YYYY-MM-DD"; timestamps are TEXT ISO 8601.
 * - Booleans are INTEGER 0/1 (SQLite has no boolean type).
 *
 * After changing this file, run `npm run db:generate` to write a new
 * migration into /drizzle, and commit the migration with the change.
 */
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
// Relative imports on purpose: drizzle-kit loads this file outside Next.js
// and does not resolve the "@/" path alias.
import {
  ACCOUNT_TYPES,
  RECURRENCE_UNITS,
  RULE_DIRECTIONS,
  RULE_FIELDS,
  RULE_OPERATORS,
  SCHEDULE_KINDS,
  WEEKEND_RULES,
} from "../domain/types";
import { CURRENCIES, type CurrencyCode } from "../lib/money";

const CURRENCY_CODES = Object.keys(CURRENCIES) as [CurrencyCode, ...CurrencyCode[]];

export const accounts = sqliteTable("accounts", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  type: text("type", { enum: ACCOUNT_TYPES }).notNull(),
  currency: text("currency", { enum: CURRENCY_CODES }).notNull(),
  openingBalance: integer("opening_balance").notNull(),
  openingDate: text("opening_date").notNull(),
  institution: text("institution"),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
});

export const categories = sqliteTable("categories", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  group: text("group_name").notNull(),
  kind: text("kind", { enum: ["income", "expense"] }).notNull(),
  color: text("color").notNull(),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
});

export const transactions = sqliteTable(
  "transactions",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "restrict" }),
    date: text("date").notNull(),
    amount: integer("amount").notNull(),
    payee: text("payee").notNull(),
    memo: text("memo").notNull().default(""),
    categoryId: text("category_id").references(() => categories.id, { onDelete: "set null" }),
    status: text("status", { enum: ["pending", "cleared", "reconciled"] }).notNull(),
    transferGroupId: text("transfer_group_id"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    // The account register: one account's rows in date order.
    index("transactions_account_date_idx").on(t.accountId, t.date),
    // Reports across all accounts for a date range.
    index("transactions_date_idx").on(t.date),
    index("transactions_category_idx").on(t.categoryId),
    index("transactions_transfer_idx").on(t.transferGroupId),
  ],
);

export const categoryRules = sqliteTable(
  "category_rules",
  {
    id: text("id").primaryKey(),
    field: text("field", { enum: RULE_FIELDS }).notNull(),
    operator: text("operator", { enum: RULE_OPERATORS }).notNull(),
    pattern: text("pattern").notNull(),
    caseSensitive: integer("case_sensitive", { mode: "boolean" }).notNull().default(false),
    direction: text("direction", { enum: RULE_DIRECTIONS }).notNull().default("any"),
    // Rules belong to their account and category: delete those, the rule goes too.
    accountId: text("account_id").references(() => accounts.id, { onDelete: "cascade" }),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    priority: integer("priority").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("category_rules_priority_idx").on(t.priority)],
);

export const recurringSchedules = sqliteTable("recurring_schedules", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind", { enum: SCHEDULE_KINDS }).notNull(),
  accountId: text("account_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  toAccountId: text("to_account_id").references(() => accounts.id, { onDelete: "cascade" }),
  amount: integer("amount").notNull(),
  categoryId: text("category_id").references(() => categories.id, { onDelete: "set null" }),
  memo: text("memo").notNull().default(""),
  unit: text("unit", { enum: RECURRENCE_UNITS }).notNull(),
  interval: integer("interval").notNull(),
  startDate: text("start_date").notNull(),
  endDate: text("end_date"),
  weekendRule: text("weekend_rule", { enum: WEEKEND_RULES }).notNull().default("none"),
  nextIndex: integer("next_index").notNull().default(0),
  createdAt: text("created_at").notNull(),
});

/** One CSV import: what came in, from where, and when. Makes "undo import" possible. */
export const importBatches = sqliteTable("import_batches", {
  id: text("id").primaryKey(),
  accountId: text("account_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  fileName: text("file_name").notNull(),
  importedCount: integer("imported_count").notNull(),
  duplicateCount: integer("duplicate_count").notNull(),
  errorCount: integer("error_count").notNull(),
  createdAt: text("created_at").notNull(),
});

/** Which transactions an import created. Rows vanish with their transaction. */
export const importBatchItems = sqliteTable(
  "import_batch_items",
  {
    batchId: text("batch_id")
      .notNull()
      .references(() => importBatches.id, { onDelete: "cascade" }),
    transactionId: text("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.batchId, t.transactionId] }), index("import_batch_items_tx_idx").on(t.transactionId)],
);

/** The last column mapping used for each account, so next month's file is one click. */
export const importProfiles = sqliteTable("import_profiles", {
  accountId: text("account_id")
    .primaryKey()
    .references(() => accounts.id, { onDelete: "cascade" }),
  mapping: text("mapping").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/**
 * Checking an account against a bank statement. While in progress the
 * ticked transactions live in reconciliation_items; on completion they are
 * marked reconciled (locked), and the items record which ones, for undo.
 */
export const reconciliations = sqliteTable(
  "reconciliations",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    statementDate: text("statement_date").notNull(),
    /** Signed like the account balance: negative for money owed on a card. */
    statementBalance: integer("statement_balance").notNull(),
    status: text("status", { enum: ["in_progress", "completed"] }).notNull(),
    adjustmentTransactionId: text("adjustment_transaction_id").references(() => transactions.id, { onDelete: "set null" }),
    createdAt: text("created_at").notNull(),
    completedAt: text("completed_at"),
  },
  (t) => [index("reconciliations_account_idx").on(t.accountId, t.status)],
);

export const reconciliationItems = sqliteTable(
  "reconciliation_items",
  {
    reconciliationId: text("reconciliation_id")
      .notNull()
      .references(() => reconciliations.id, { onDelete: "cascade" }),
    transactionId: text("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.reconciliationId, t.transactionId] })],
);

/*
 * The journal: an append-only, double-entry record of every change to money.
 * Rows here are never updated (database triggers refuse it, see
 * src/db/journal-repository.ts); an edit is a reversal plus a new entry.
 */

/** One user action: who, when, and what it was called. */
export const journalOperations = sqliteTable("journal_operations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  at: text("at").notNull(),
  actorId: text("actor_id"),
  actorName: text("actor_name"),
  label: text("label").notNull(),
  /** Set when this operation undid another. */
  undoOf: integer("undo_of"),
});

export const journalEntries = sqliteTable(
  "journal_entries",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    operationId: integer("operation_id")
      .notNull()
      .references(() => journalOperations.id),
    /** A transaction id, a transfer group id, or "opening:<account id>". */
    sourceId: text("source_id").notNull(),
    kind: text("kind", { enum: ["post", "reversal"] }).notNull(),
    /** For reversals: the entry being cancelled. Each entry can be reversed once. */
    reverses: integer("reverses"),
    occurredOn: text("occurred_on").notNull(),
    /** The rows (or account) as they were, as JSON: what the activity log describes and undo restores. */
    snapshot: text("snapshot").notNull(),
  },
  (t) => [
    index("journal_entries_source_idx").on(t.sourceId),
    index("journal_entries_operation_idx").on(t.operationId),
    uniqueIndex("journal_entries_reverses_idx").on(t.reverses),
  ],
);

export const postings = sqliteTable(
  "postings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    entryId: integer("entry_id")
      .notNull()
      .references(() => journalEntries.id),
    ledgerAccount: text("ledger_account").notNull(),
    amount: integer("amount").notNull(),
    currency: text("currency").notNull(),
  },
  (t) => [index("postings_entry_idx").on(t.entryId), index("postings_ledger_idx").on(t.ledgerAccount)],
);

/** Saved "what if" scenarios. The changes are JSON, validated by src/domain/scenario.ts. */
export const scenarios = sqliteTable("scenarios", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  horizonMonths: integer("horizon_months").notNull(),
  changes: text("changes").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** App-wide preferences as key/value pairs (e.g. "mainCurrency" -> "EUR"). */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

/** How much is planned for one category in one month ("2026-11"). */
export const budgets = sqliteTable(
  "budgets",
  {
    month: text("month").notNull(),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    amount: integer("amount").notNull(),
  },
  (t) => [primaryKey({ columns: [t.month, t.categoryId] })],
);

/** Per-category budget behaviour that does not change month to month. */
export const budgetSettings = sqliteTable("budget_settings", {
  categoryId: text("category_id")
    .primaryKey()
    .references(() => categories.id, { onDelete: "cascade" }),
  /** Carry leftover money (or overspending) into the next month. */
  rollover: integer("rollover", { mode: "boolean" }).notNull().default(false),
});

export const transactionSplits = sqliteTable(
  "transaction_splits",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    transactionId: text("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
    /** Keeps splits in the order the user entered them. */
    position: integer("position").notNull(),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    amount: integer("amount").notNull(),
    memo: text("memo").notNull().default(""),
  },
  (t) => [
    uniqueIndex("transaction_splits_position_idx").on(t.transactionId, t.position),
    index("transaction_splits_category_idx").on(t.categoryId),
  ],
);
