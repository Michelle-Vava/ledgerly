"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { listAccounts, listCategories, listTransactions } from "@/db/repository";
import { listSchedules } from "@/db/recurring-repository";
import { preferredCurrency } from "@/db/account-repository";
import { ScenarioError, deleteScenario as removeScenario, getScenario, saveScenario as storeScenario } from "@/db/scenario-repository";
import { budgetCurrency } from "@/domain/budgets";
import { TEMPLATES, buildBaseline, parseChanges, templateChanges, type TemplateId } from "@/domain/scenario";
import { todayISO } from "@/lib/dates";
import { getWritableDb } from "@/server/db";

export interface ScenarioState {
  error?: string;
  savedAt?: number;
}

function text(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === "string" ? v : "";
}

/** Creates a scenario, empty or from a template fitted to this household, and opens it. */
export async function createScenario(formData: FormData): Promise<void> {
  const db = await getWritableDb();
  const template = text(formData, "template");
  const now = new Date().toISOString();
  const id = `scn_${randomUUID()}`;
  let name = text(formData, "name").trim() || "New scenario";
  let changes: ReturnType<typeof parseChanges> = [];
  if (template in TEMPLATES) {
    const accounts = listAccounts(db);
    const baseline = buildBaseline({
      today: todayISO(),
      currency: budgetCurrency(accounts, preferredCurrency(db)),
      accounts,
      categories: listCategories(db),
      transactions: listTransactions(db),
      schedules: listSchedules(db),
    });
    name = TEMPLATES[template as TemplateId];
    changes = templateChanges(template as TemplateId, baseline, () => `chg_${randomUUID()}`);
  }
  storeScenario(db, { id, name, horizonMonths: 24, changes, createdAt: now, updatedAt: now });
  redirect(`/scenarios/${id}`);
}

/** Saves the editor's name, horizon and changes. Everything is re-validated here. */
export async function saveScenario(_prev: ScenarioState, formData: FormData): Promise<ScenarioState> {
  const db = await getWritableDb();
  const existing = getScenario(db, text(formData, "id"));
  if (!existing) return { error: "This scenario no longer exists." };
  const raw = text(formData, "changes");
  const changes = parseChanges(raw);
  // parseChanges drops invalid entries; refuse instead of silently losing the user's work.
  let submitted = 0;
  try {
    const parsed: unknown = JSON.parse(raw);
    submitted = Array.isArray(parsed) ? parsed.length : -1;
  } catch {
    submitted = -1;
  }
  if (submitted !== changes.length) return { error: "Some changes aren't complete yet. Fix the highlighted ones, then save." };
  try {
    storeScenario(db, { ...existing, name: text(formData, "name"), horizonMonths: Number(text(formData, "horizon")), changes, updatedAt: new Date().toISOString() });
  } catch (error) {
    if (error instanceof ScenarioError) return { error: error.message };
    throw error;
  }
  refresh();
  return { savedAt: Date.now() };
}

export async function deleteScenario(formData: FormData): Promise<void> {
  removeScenario(await getWritableDb(), text(formData, "id"));
  redirect("/scenarios");
}
