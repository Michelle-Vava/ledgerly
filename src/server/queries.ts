/**
 * Data for pages. Each function awaits `connection()` first: better-sqlite3
 * is synchronous, and without it Next.js would run the query once at build
 * time and serve stale balances forever. Callers must sit inside <Suspense>.
 */
import { connection } from "next/server";
import { getTransactionGroup, listAccounts, listCategories, listTransactions } from "@/db/repository";
import { toFormValues, type TransactionFormValues } from "@/domain/transaction-form";
import { categoryUsage, listRules } from "@/db/category-repository";
import { describeRule, planRuleApplication, ruleMatches, suggestRules, type RuleSuggestion } from "@/domain/rules";
import {
  ACCOUNT_TYPE_INFO,
  type Account,
  type Category,
  type CategoryRule,
  type RecurringSchedule,
  type Transaction,
} from "@/domain/types";
import {
  buildRegister,
  categoryLabel,
  paginate,
  type Page,
  type RegisterRow,
  type RegisterTotals,
} from "@/domain/register";
import {
  applyFilter,
  totalsByCurrency,
  type FilterTotals,
  type TransactionFilter,
} from "@/domain/transaction-filter";
import { addDays, monthKey, todayISO, type ISODate } from "@/lib/dates";
import { listSchedules } from "@/db/recurring-repository";
import { accountHistory, listSettings, preferredCurrency } from "@/db/account-repository";
import { listImportBatches, listImportProfiles, type ImportBatch } from "@/db/import-repository";
import type { ImportMapping } from "@/domain/csv-import";
import { buildDashboard, type Dashboard } from "@/domain/dashboard";
import { checkJournal, listOperations, trialBalance, type JournalCheck, type TrialBalanceLine } from "@/db/journal-repository";
import { undoProblem } from "@/db/activity-repository";
import { changesOf, describeChange } from "@/domain/journal";
import { requireSession } from "@/server/session";
import { getScenario, listScenarios, type SavedScenario } from "@/db/scenario-repository";
import { buildBaseline, project, summarize as summarizeScenario, type Baseline } from "@/domain/scenario";
import { getOpenReconciliation, listCompletedReconciliations, selectedIds } from "@/db/reconcile-repository";
import { candidates as candidateTransactions, reconciledBalance, type Reconciliation } from "@/domain/reconcile";
import {
  isReportRange,
  monthlyFlows,
  netWorthByMonth,
  previousPeriod,
  resolveRange,
  spendingByCategory,
  summarize,
  topPayees,
  type CategorySpend,
  type MonthFlow,
  type NetWorthPoint,
  type PayeeSpend,
  type PeriodSummary,
  type ReportRange,
} from "@/domain/reports";
import { balancesByAccount } from "@/domain/balances";
import {
  describeFrequency,
  detectRecurring,
  findLikelyPayment,
  forecastBalances,
  nextOccurrence,
  pendingOccurrences,
  type AccountForecast,
  type Occurrence,
  type ScheduleSuggestion,
} from "@/domain/recurring";
import { listBudgets, listRolloverCategoryIds } from "@/db/budget-repository";
import {
  averageSpending,
  budgetCurrency,
  buildBudgetMonth,
  isMonthKey,
  monthlyActivity,
  shiftMonth,
  type BudgetMonth,
  type MonthKey,
} from "@/domain/budgets";
import type { CurrencyCode } from "@/lib/money";
import { getDb } from "./db";

export interface AccountSummary {
  account: Account;
  balance: number;
  clearedBalance: number;
  pendingCount: number;
  transactionCount: number;
  lastActivity: ISODate | null;
}

export async function getAccountSummaries(): Promise<AccountSummary[]> {
  await connection();
  const db = await getDb();
  const categories = new Map(listCategories(db).map((c) => [c.id, c]));
  const transactions = listTransactions(db);

  return listAccounts(db).map((account) => {
    const { rows, totals } = buildRegister(account, transactions, categories);
    return {
      account,
      balance: totals.balance,
      clearedBalance: totals.clearedBalance,
      pendingCount: totals.pendingCount,
      transactionCount: rows.length,
      lastActivity: rows[0]?.transaction.date ?? null,
    };
  });
}

export interface AccountRegisterView {
  account: Account;
  totals: RegisterTotals;
  page: Page<RegisterRow>;
}

export const REGISTER_PAGE_SIZE = 50;

export async function getAccountRegister(accountId: string, page: number): Promise<AccountRegisterView | null> {
  await connection();
  const db = await getDb();
  const account = listAccounts(db).find((a) => a.id === accountId);
  if (!account) return null;

  const categories = new Map(listCategories(db).map((c) => [c.id, c]));
  const { rows, totals } = buildRegister(account, listTransactions(db, { accountId }), categories);
  return { account, totals, page: paginate(rows, page, REGISTER_PAGE_SIZE) };
}

export interface TransactionListRow {
  transaction: Transaction;
  account: Account;
  categoryLabel: string;
}

export interface TransactionsView {
  filter: TransactionFilter;
  page: Page<TransactionListRow>;
  totals: FilterTotals[];
  accounts: Account[];
  categories: Category[];
}

export const TRANSACTIONS_PAGE_SIZE = 50;

/**
 * Every transaction across all accounts, filtered and sorted by `filter`.
 * Filtering runs in memory: fast for tens of thousands of rows. Moving it
 * into SQL is the plan if ledgers grow far beyond that.
 */
export async function getTransactionsView(filter: TransactionFilter, page: number): Promise<TransactionsView> {
  await connection();
  const db = await getDb();
  const accounts = listAccounts(db);
  const categories = listCategories(db);
  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  const filtered = applyFilter(listTransactions(db), filter, accountMap);
  const pageOfRows = paginate(filtered, page, TRANSACTIONS_PAGE_SIZE);
  return {
    filter,
    page: {
      ...pageOfRows,
      items: pageOfRows.items.map((transaction) => ({
        transaction,
        account: accountMap.get(transaction.accountId)!,
        categoryLabel: categoryLabel(transaction, categoryMap),
      })),
    },
    totals: totalsByCurrency(filtered, accountMap),
    accounts,
    categories,
  };
}

export interface TransactionFormOptions {
  accounts: Account[];
  categories: Category[];
  today: ISODate;
}

export async function getTransactionFormOptions(): Promise<TransactionFormOptions> {
  await connection();
  const db = await getDb();
  return {
    accounts: listAccounts(db).filter((a) => !a.archived),
    categories: listCategories(db).filter((c) => !c.archived),
    today: todayISO(),
  };
}

export interface TransactionEditView extends TransactionFormOptions {
  /** The transaction and, for a transfer, its other side. */
  rows: Transaction[];
  values: TransactionFormValues;
  locked: boolean;
}

export async function getTransactionForEdit(id: string): Promise<TransactionEditView | null> {
  const options = await getTransactionFormOptions();
  const db = await getDb();
  const rows = getTransactionGroup(db, id);
  if (rows.length === 0) return null;
  const allAccounts = new Map(listAccounts(db).map((a) => [a.id, a]));
  return {
    ...options,
    // An archived account still has to appear in the form for its own rows.
    accounts: [...allAccounts.values()].filter((a) => !a.archived || rows.some((r) => r.accountId === a.id)),
    rows,
    values: toFormValues(rows, allAccounts),
    locked: rows.some((r) => r.status === "reconciled"),
  };
}

export interface CategoriesView {
  categories: Category[];
  /** Transactions plus split lines using each category. */
  usage: Record<string, number>;
  rulesPerCategory: Record<string, number>;
}

export async function getCategoriesView(): Promise<CategoriesView> {
  await connection();
  const db = await getDb();
  const rulesPerCategory: Record<string, number> = {};
  for (const r of listRules(db)) rulesPerCategory[r.categoryId] = (rulesPerCategory[r.categoryId] ?? 0) + 1;
  return {
    categories: listCategories(db),
    usage: Object.fromEntries(categoryUsage(db)),
    rulesPerCategory,
  };
}

export interface RuleRow {
  rule: CategoryRule;
  description: string;
  category: Category | undefined;
  /** Past transactions this rule matches, whatever their current category. */
  matches: number;
}

export interface RulesView {
  rows: RuleRow[];
  accounts: Account[];
  categories: Category[];
  /** Uncategorized transactions the rules would categorize right now. */
  pending: number;
  suggestions: (RuleSuggestion & { category: Category | undefined })[];
}

export async function getRulesView(): Promise<RulesView> {
  await connection();
  const db = await getDb();
  const accounts = listAccounts(db);
  const categories = listCategories(db);
  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const rules = listRules(db);
  const transactions = listTransactions(db);

  return {
    rows: rules.map((rule) => ({
      rule,
      description: describeRule(rule, accountMap),
      category: categoryMap.get(rule.categoryId),
      matches: transactions.filter((t) => ruleMatches({ ...rule, enabled: true }, t)).length,
    })),
    accounts,
    categories,
    pending: planRuleApplication(rules, transactions).length,
    suggestions: suggestRules(transactions, rules).map((s) => ({ ...s, category: categoryMap.get(s.categoryId) })),
  };
}

export interface BudgetView {
  budget: BudgetMonth;
  currentMonth: MonthKey;
  /** Three-month average spending per category, for "fill from average". */
  averages: Record<string, number>;
  hasPreviousBudgets: boolean;
}

export async function getBudgetView(requestedMonth: string | undefined): Promise<BudgetView> {
  await connection();
  const db = await getDb();
  const currentMonth = monthKey(todayISO());
  const month = isMonthKey(requestedMonth) ? requestedMonth : currentMonth;

  const accounts = listAccounts(db);
  const categories = listCategories(db);
  const currency = budgetCurrency(accounts, preferredCurrency(db));
  const activity = monthlyActivity(listTransactions(db), accounts, currency);
  const budgets = listBudgets(db);

  const budget = buildBudgetMonth({
    month,
    currency,
    categories,
    budgets,
    rolloverCategoryIds: listRolloverCategoryIds(db),
    activity,
  });
  const averages: Record<string, number> = {};
  for (const line of budget.lines) averages[line.category.id] = averageSpending(activity, line.category.id, month, currency);

  return {
    budget,
    currentMonth,
    averages,
    hasPreviousBudgets: budgets.some((b) => b.month === shiftMonth(month, -1)),
  };
}

export const UPCOMING_DAYS = 30;

export interface UpcomingItem {
  schedule: RecurringSchedule;
  occurrence: Occurrence;
  account: Account;
  toAccount: Account | null;
  overdue: boolean;
  /** An already-entered transaction that looks like this payment. */
  likelyPayment: Transaction | null;
}

export interface RecurringView {
  today: ISODate;
  upcoming: UpcomingItem[];
  schedules: { schedule: RecurringSchedule; frequency: string; next: Occurrence | null; account: Account | undefined; category: Category | undefined }[];
  forecast: (AccountForecast & { account: Account })[];
  suggestions: (ScheduleSuggestion & { account: Account | undefined })[];
  accounts: Account[];
  categories: Category[];
}

export async function getRecurringView(): Promise<RecurringView> {
  await connection();
  const db = await getDb();
  const today = todayISO();
  const accounts = listAccounts(db);
  const categories = listCategories(db);
  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const schedules = listSchedules(db);
  const transactions = listTransactions(db);
  const until = addDays(today, UPCOMING_DAYS);

  // Each existing payment can explain at most one occurrence.
  const claimed = new Set<string>();
  const upcoming: UpcomingItem[] = [];
  for (const schedule of schedules) {
    for (const occ of pendingOccurrences(schedule, until)) {
      const likelyPayment = findLikelyPayment(schedule, occ, transactions, claimed);
      if (likelyPayment) claimed.add(likelyPayment.id);
      upcoming.push({
        schedule,
        occurrence: occ,
        account: accountMap.get(schedule.accountId)!,
        toAccount: schedule.toAccountId ? (accountMap.get(schedule.toAccountId) ?? null) : null,
        overdue: occ.due < today,
        likelyPayment,
      });
    }
  }
  upcoming.sort((a, b) => a.occurrence.due.localeCompare(b.occurrence.due) || a.schedule.name.localeCompare(b.schedule.name));

  return {
    today,
    upcoming,
    schedules: schedules.map((schedule) => ({
      schedule,
      frequency: describeFrequency(schedule),
      next: nextOccurrence(schedule),
      account: accountMap.get(schedule.accountId),
      category: schedule.categoryId ? categoryMap.get(schedule.categoryId) : undefined,
    })),
    forecast: forecastBalances(
      accounts.filter((a) => !a.archived),
      balancesByAccount(accounts, transactions),
      schedules,
      today,
      UPCOMING_DAYS,
      (a) => ACCOUNT_TYPE_INFO[a.type].liability,
    ).map((f) => ({ ...f, account: accountMap.get(f.accountId)! })),
    suggestions: detectRecurring(transactions, schedules, today).map((s) => ({ ...s, account: accountMap.get(s.accountId) })),
    accounts: accounts.filter((a) => !a.archived),
    categories: categories.filter((c) => !c.archived),
  };
}

export interface ImportView {
  accounts: Account[];
  profiles: Record<string, ImportMapping>;
  batches: (ImportBatch & { account: Account | undefined })[];
}

export async function getImportView(): Promise<ImportView> {
  await connection();
  const db = await getDb();
  const accounts = listAccounts(db);
  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  return {
    accounts: accounts.filter((a) => !a.archived),
    profiles: listImportProfiles(db),
    batches: listImportBatches(db).map((b) => ({ ...b, account: accountMap.get(b.accountId) })),
  };
}

export interface ReportsView {
  range: ReportRange;
  months: MonthKey[];
  currency: CurrencyCode;
  flows: MonthFlow[];
  summary: PeriodSummary;
  previous: PeriodSummary | null;
  categories: CategorySpend[];
  netWorth: NetWorthPoint[];
  payees: PayeeSpend[];
  excludedCurrencies: CurrencyCode[];
}

export async function getReportsView(requested: string | undefined): Promise<ReportsView> {
  await connection();
  const db = await getDb();
  const range: ReportRange = isReportRange(requested) ? requested : "12m";
  const today = todayISO();
  const accounts = listAccounts(db);
  const categories = listCategories(db);
  const transactions = listTransactions(db);
  const currency = budgetCurrency(accounts, preferredCurrency(db));
  const firstDate = transactions.reduce<string | null>((min, t) => (min === null || t.date < min ? t.date : min), null);
  const months = resolveRange(range, monthKey(today), firstDate ? monthKey(firstDate) : null);
  const flows = monthlyFlows(transactions, accounts, categories, currency, months);
  const before = previousPeriod(months);
  // Compare only when the data covers the whole earlier period; a half-empty
  // comparison would show a misleading jump.
  const canCompare = range !== "all" && firstDate !== null && before.length > 0 && monthKey(firstDate) <= before[0];

  return {
    range,
    months,
    currency,
    flows,
    summary: summarize(flows),
    previous: canCompare ? summarize(monthlyFlows(transactions, accounts, categories, currency, before)) : null,
    categories: spendingByCategory(transactions, accounts, categories, currency, months),
    netWorth: netWorthByMonth(transactions, accounts, currency, months, today),
    payees: topPayees(transactions, accounts, categories, currency, months),
    excludedCurrencies: [...new Set(accounts.map((a) => a.currency).filter((c) => c !== currency))],
  };
}

export interface AccountEditView {
  account: Account;
  transactionCount: number;
  firstTransactionDate: ISODate | null;
  today: ISODate;
}

export async function getAccountEditView(id: string): Promise<AccountEditView | null> {
  await connection();
  const db = await getDb();
  const account = listAccounts(db).find((a) => a.id === id);
  if (!account) return null;
  return { account, ...accountHistory(db, id), today: todayISO() };
}

export async function getToday(): Promise<ISODate> {
  await connection();
  return todayISO();
}

export interface SettingsView {
  mainCurrency: string;
  automaticCurrency: CurrencyCode;
  counts: { accounts: number; transactions: number; categories: number };
}

export async function getSettingsView(): Promise<SettingsView> {
  await connection();
  const db = await getDb();
  const accounts = listAccounts(db);
  return {
    mainCurrency: listSettings(db).mainCurrency ?? "",
    automaticCurrency: budgetCurrency(accounts),
    counts: { accounts: accounts.length, transactions: listTransactions(db).length, categories: listCategories(db).length },
  };
}

export async function getDashboard(): Promise<Dashboard> {
  await connection();
  const db = await getDb();
  const accounts = listAccounts(db);
  return buildDashboard({
    today: todayISO(),
    currency: budgetCurrency(accounts, preferredCurrency(db)),
    accounts,
    categories: listCategories(db),
    transactions: listTransactions(db),
    budgets: listBudgets(db),
    rolloverCategoryIds: listRolloverCategoryIds(db),
    schedules: listSchedules(db),
  });
}

export interface ReconcileView {
  account: Account;
  today: ISODate;
  open: Reconciliation | null;
  selected: string[];
  candidates: Transaction[];
  reconciledBalance: number;
  history: Reconciliation[];
}

export async function getReconcileView(accountId: string, includeLater: boolean): Promise<ReconcileView | null> {
  await connection();
  const db = await getDb();
  const account = listAccounts(db).find((a) => a.id === accountId);
  if (!account) return null;
  const transactions = listTransactions(db, { accountId });
  const open = getOpenReconciliation(db, accountId);
  return {
    account,
    today: todayISO(),
    open,
    selected: open ? [...selectedIds(db, open.id)] : [],
    candidates: open ? candidateTransactions(transactions, accountId, open.statementDate, includeLater) : [],
    reconciledBalance: reconciledBalance(account, transactions),
    history: listCompletedReconciliations(db, accountId),
  };
}

export interface ActivityItem {
  id: number;
  at: string;
  actorName: string | null;
  label: string;
  undoOf: number | null;
  lines: string[];
  more: number;
  /** Null when it can be undone; otherwise why not. */
  undoProblem: string | null;
}

export interface ActivityView {
  items: ActivityItem[];
  check: JournalCheck;
  trialBalance: (TrialBalanceLine & { name: string; kind: string })[];
  canWrite: boolean;
}

const MAX_LINES = 6;

export async function getActivityView(): Promise<ActivityView> {
  await connection();
  const session = await requireSession();
  const db = await getDb();
  const accounts = listAccounts(db);
  const categories = listCategories(db);
  const names = {
    accounts: new Map(accounts.map((a) => [a.id, a])),
    categories: new Map(categories.map((c) => [c.id, c])),
  };

  const items = listOperations(db, 40).map((op) => {
    const changes = changesOf(op.entries.map((e) => ({ sourceId: e.sourceId, kind: e.kind, rows: e.rows })));
    const opening = op.entries.filter((e) => e.sourceId.startsWith("opening:") && e.kind === "post").length;
    const lines = changes.map((c) => describeChange(c, names));
    if (opening > 0) lines.push(`${opening} opening balance${opening === 1 ? "" : "s"} recorded`);
    return {
      id: op.id,
      at: op.at,
      actorName: op.actorName,
      label: op.label,
      undoOf: op.undoOf,
      lines: lines.slice(0, MAX_LINES),
      more: Math.max(0, lines.length - MAX_LINES),
      undoProblem: undoProblem(db, op),
    };
  });

  const nameOf = (ledgerAccount: string) => {
    const [kind, id] = ledgerAccount.split(":");
    if (kind === "account") return { kind: "Account", name: names.accounts.get(id)?.name ?? `deleted account (${id})` };
    if (kind === "category") return { kind: "Category", name: names.categories.get(id)?.name ?? `deleted category (${id})` };
    if (kind === "equity") return { kind: "Equity", name: "Opening balances" };
    return { kind: "Suspense", name: "Uncategorized" };
  };

  return {
    items,
    check: checkJournal(db),
    trialBalance: trialBalance(db).map((l) => ({ ...l, ...nameOf(l.ledgerAccount) })),
    canWrite: session.role !== "viewer",
  };
}

export interface ScenariosView {
  baseline: Baseline;
  scenarios: (SavedScenario & { endNetWorth: number; baselineEndNetWorth: number })[];
  canWrite: boolean;
}

async function loadBaseline(): Promise<Baseline> {
  const db = await getDb();
  const accounts = listAccounts(db);
  return buildBaseline({
    today: todayISO(),
    currency: budgetCurrency(accounts, preferredCurrency(db)),
    accounts,
    categories: listCategories(db),
    transactions: listTransactions(db),
    schedules: listSchedules(db),
  });
}

export async function getScenariosView(): Promise<ScenariosView> {
  await connection();
  const session = await requireSession();
  const db = await getDb();
  const baseline = await loadBaseline();
  return {
    baseline,
    canWrite: session.role !== "viewer",
    scenarios: listScenarios(db).map((s) => ({
      ...s,
      endNetWorth: summarizeScenario(project(baseline, s.changes, s.horizonMonths)).endNetWorth,
      baselineEndNetWorth: summarizeScenario(project(baseline, [], s.horizonMonths)).endNetWorth,
    })),
  };
}

export interface ScenarioEditView {
  baseline: Baseline;
  scenario: SavedScenario;
  canWrite: boolean;
}

export async function getScenarioEditView(id: string): Promise<ScenarioEditView | null> {
  await connection();
  const session = await requireSession();
  const scenario = getScenario(await getDb(), id);
  if (!scenario) return null;
  return { baseline: await loadBaseline(), scenario, canWrite: session.role !== "viewer" };
}

/** Sum of balances split into what you own and what you owe, per currency. */
export function summarizeNetWorth(summaries: readonly AccountSummary[]) {
  const byCurrency = new Map<CurrencyCode, { assets: number; liabilities: number }>();
  for (const s of summaries) {
    const entry = byCurrency.get(s.account.currency) ?? { assets: 0, liabilities: 0 };
    if (ACCOUNT_TYPE_INFO[s.account.type].liability) entry.liabilities += s.balance;
    else entry.assets += s.balance;
    byCurrency.set(s.account.currency, entry);
  }
  return [...byCurrency].map(([currency, t]) => ({ currency, ...t, netWorth: t.assets + t.liabilities }));
}
