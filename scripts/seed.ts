/**
 * Creates the fictional demo: three made-up people sharing one household
 * (with 18 months of finances), plus a second, empty household that only
 * Alex can see, to show that households are separate.
 *
 *   npm run db:seed
 *
 * WARNING: replaces the users, households and household ledgers in the data
 * folder (LEDGERLY_DATA_DIR, default ./data). The pre-household
 * data/ledgerly.db, if any, is left alone.
 *
 * No password is stored in this repository. The demo password comes from
 * LEDGERLY_DEMO_PASSWORD, or a random one is generated and printed.
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { addMember, createUser } from "@/db/auth-repository";
import { listAccounts, listTransactions } from "@/db/repository";
import { balancesByAccount } from "@/domain/balances";
import { todayISO } from "@/lib/dates";
import { formatAmount } from "@/lib/money";
import { loadDemoData } from "@/server/demo";
import { setUpHousehold } from "@/server/households";
import { hashPassword } from "@/server/password";
import { dataDir, getAppDb, openHouseholdDb } from "@/server/storage";

const PEOPLE = [
  { id: "usr_demo_alex", name: "Alex Rivera", email: "alex@example.com", role: "owner" as const },
  { id: "usr_demo_sam", name: "Sam Lee", email: "sam@example.com", role: "editor" as const },
  { id: "usr_demo_jordan", name: "Jordan Park", email: "jordan@example.com", role: "viewer" as const },
];

async function main() {
  const dir = dataDir();
  // Start clean: the control database and every household ledger.
  for (const name of ["app.db", "app.db-wal", "app.db-shm"]) fs.rmSync(path.join(dir, name), { force: true });
  fs.rmSync(path.join(dir, "households"), { recursive: true, force: true });

  const password = process.env.LEDGERLY_DEMO_PASSWORD ?? randomBytes(9).toString("base64url");
  const passwordHash = await hashPassword(password);
  const db = getAppDb();
  const now = new Date().toISOString();
  for (const p of PEOPLE) createUser(db, { id: p.id, name: p.name, email: p.email, passwordHash, createdAt: now });

  const started = performance.now();
  const shared = await setUpHousehold("Rivera–Lee household", PEOPLE[0].id, { adoptLegacy: false });
  for (const p of PEOPLE.slice(1)) addMember(db, shared, p.id, p.role, now);
  const summary = loadDemoData(openHouseholdDb(shared), todayISO());

  // A second household only Alex belongs to: switching between them shows they never mix.
  await setUpHousehold("Alex's side business", PEOPLE[0].id, { adoptLegacy: false });
  const ms = Math.round(performance.now() - started);

  const ledger = openHouseholdDb(shared);
  const accounts = listAccounts(ledger);
  const balances = balancesByAccount(accounts, listTransactions(ledger));

  console.log(`Seeded ${dir} in ${ms} ms`);
  console.log(`  Rivera–Lee household: ${summary.accounts} accounts, ${summary.transactions} transactions, ${summary.schedules} recurring schedules`);
  for (const a of accounts) console.log(`    ${a.name.padEnd(20)} ${formatAmount(balances.get(a.id) ?? 0, a.currency).padStart(14)}`);
  console.log("  Sign in with any of these fictional people:");
  for (const p of PEOPLE) console.log(`    ${p.email.padEnd(22)} ${p.role}`);
  console.log(`  Password for all three: ${password}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
