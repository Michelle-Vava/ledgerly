import { connection } from "next/server";
import { exportAll } from "@/db/backup-repository";
import { makeBackup } from "@/domain/backup";
import { transactionsToCsv } from "@/domain/export";
import { todayISO } from "@/lib/dates";
import { getSession } from "@/server/session";
import { openHouseholdDb } from "@/server/storage";

/**
 * Downloads: GET /api/export?format=json (full backup) or ?format=csv
 * (transactions for spreadsheets). Always generated fresh, never cached.
 */
export async function GET(request: Request): Promise<Response> {
  // Without this, a GET handler could be prerendered at build time and serve stale data.
  await connection();
  const format = new URL(request.url).searchParams.get("format");
  // Any member may export what they can already see; signed-out requests get 401, not a redirect page.
  const session = await getSession();
  if (!session) return new Response("Sign in to export.", { status: 401, headers: { "Cache-Control": "no-store" } });
  const data = exportAll(openHouseholdDb(session.household.id));
  const stamp = todayISO();
  const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

  if (format === "csv") {
    // The byte-order mark makes Excel read the file as UTF-8 (so "Café" stays "Café").
    return new Response(`﻿${transactionsToCsv(data.transactions, data.accounts, data.categories)}`, {
      headers: { ...headers, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="ledgerly-transactions-${stamp}.csv"` },
    });
  }
  if (format === "json") {
    return new Response(JSON.stringify(makeBackup(data, new Date().toISOString()), null, 2), {
      headers: { ...headers, "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="ledgerly-backup-${stamp}.json"` },
    });
  }
  return new Response("Unknown format. Use ?format=json or ?format=csv.", { status: 400, headers });
}
