"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { accountHistory, createAccount, deleteEmptyAccount, updateAccount } from "@/db/account-repository";
import { listAccounts } from "@/db/repository";
import { accountIdFor, validateAccountInput, type AccountErrors } from "@/domain/accounts";
import { getWritableDb } from "@/server/db";

export interface AccountFormState {
  errors: AccountErrors;
}

function text(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === "string" ? v : "";
}

function readInput(formData: FormData) {
  return {
    name: text(formData, "name"),
    type: text(formData, "type"),
    currency: text(formData, "currency"),
    openingBalance: text(formData, "openingBalance"),
    openingDate: text(formData, "openingDate"),
    institution: text(formData, "institution"),
  };
}

export async function saveAccount(_prev: AccountFormState, formData: FormData): Promise<AccountFormState> {
  const db = await getWritableDb();
  const all = listAccounts(db);
  const id = text(formData, "id");
  const current = id ? all.find((a) => a.id === id) : undefined;
  if (id && !current) return { errors: { form: "This account no longer exists." } };

  const result = validateAccountInput(readInput(formData), all, current ? { id: current.id, current, history: accountHistory(db, current.id) } : null);
  if (!result.ok) return { errors: result.errors };

  let targetId = id;
  if (current) {
    updateAccount(db, current.id, result.value);
  } else {
    targetId = accountIdFor(result.value.name, new Set(all.map((a) => a.id)));
    createAccount(db, { id: targetId, ...result.value, archived: false, createdAt: new Date().toISOString() });
  }
  redirect(`/accounts/${targetId}`);
}

export async function setAccountArchived(formData: FormData): Promise<void> {
  const db = await getWritableDb();
  const id = text(formData, "id");
  if (listAccounts(db).some((a) => a.id === id)) updateAccount(db, id, { archived: text(formData, "archived") === "true" });
  refresh();
}

export async function deleteAccount(_prev: AccountFormState, formData: FormData): Promise<AccountFormState> {
  if (!deleteEmptyAccount(await getWritableDb(), text(formData, "id"))) {
    return { errors: { form: "This account has transactions. Archive it instead, so your history stays intact." } };
  }
  redirect("/accounts");
}
