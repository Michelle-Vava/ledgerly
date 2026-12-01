"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import {
  addRule,
  applyRuleAssignments,
  deleteRule as removeRule,
  listRules,
  moveRule as reorderRule,
  setRuleEnabled,
} from "@/db/category-repository";
import { listAccounts, listCategories, listTransactions } from "@/db/repository";
import { planRuleApplication, validateRuleInput, type RuleErrors } from "@/domain/rules";
import { getWritableDb, getWriter } from "@/server/db";

export interface RuleFormState {
  errors: RuleErrors & { form?: string };
  savedAt?: number;
  message?: string;
}

function text(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === "string" ? v : "";
}

async function contextFor() {
  const db = await getWritableDb();
  return {
    db,
    accounts: new Map(listAccounts(db).map((a) => [a.id, a])),
    categories: new Map(listCategories(db).map((c) => [c.id, c])),
  };
}

export async function createRule(_prev: RuleFormState, formData: FormData): Promise<RuleFormState> {
  const { db, ...ctx } = await contextFor();
  const result = validateRuleInput(
    {
      field: text(formData, "field"),
      operator: text(formData, "operator"),
      pattern: text(formData, "pattern"),
      caseSensitive: text(formData, "caseSensitive") === "on",
      direction: text(formData, "direction"),
      accountId: text(formData, "accountId"),
      categoryId: text(formData, "categoryId"),
    },
    ctx,
  );
  if (!result.ok) return { errors: result.errors };
  addRule(db, `rule_${randomUUID()}`, result.value, new Date().toISOString());
  refresh();
  return { errors: {}, savedAt: Date.now() };
}

/** One-click rule from a suggestion: "payee is X → category". */
export async function createSuggestedRule(formData: FormData): Promise<void> {
  const { db, ...ctx } = await contextFor();
  const result = validateRuleInput(
    {
      field: "payee",
      operator: "equals",
      pattern: text(formData, "payee"),
      caseSensitive: false,
      direction: "any",
      accountId: "",
      categoryId: text(formData, "categoryId"),
    },
    ctx,
  );
  if (result.ok) addRule(db, `rule_${randomUUID()}`, result.value, new Date().toISOString());
  refresh();
}

export async function toggleRule(formData: FormData): Promise<void> {
  setRuleEnabled(await getWritableDb(), text(formData, "id"), text(formData, "enabled") === "true");
  refresh();
}

export async function deleteRule(formData: FormData): Promise<void> {
  removeRule(await getWritableDb(), text(formData, "id"));
  refresh();
}

export async function moveRule(formData: FormData): Promise<void> {
  reorderRule(await getWritableDb(), text(formData, "id"), text(formData, "direction") === "up" ? "up" : "down");
  refresh();
}

/** Categorizes every uncategorized transaction that a rule matches. */
export async function applyRules(_prev: RuleFormState, _formData: FormData): Promise<RuleFormState> {
  const { db, actor } = await getWriter();
  const plan = planRuleApplication(listRules(db), listTransactions(db));
  const changed = applyRuleAssignments(db, plan, { ...actor, label: "Applied categorization rules" });
  refresh();
  return { errors: {}, message: changed === 0 ? "Nothing to categorize." : `Categorized ${changed} transaction${changed === 1 ? "" : "s"}.` };
}
