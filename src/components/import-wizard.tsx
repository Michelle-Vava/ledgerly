"use client";

import Link from "next/link";
import { useActionState, useMemo, useState, type ChangeEvent } from "react";
import { previewImport, runImport, type ImportState, type PreviewState } from "@/app/import/actions";
import {
  DATE_FORMATS,
  MAX_IMPORT_BYTES,
  detectDateFormat,
  guessMapping,
  type DateFormat,
  type ImportMapping,
} from "@/domain/csv-import";
import type { Account } from "@/domain/types";
import { CsvError, DELIMITERS, detectDelimiter, parseCsv } from "@/lib/csv";
import { formatDisplayDate } from "@/lib/format";
import { formatAmount } from "@/lib/money";

const input = "rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-900";
const label = "text-xs font-medium text-neutral-500";
const primary =
  "rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300";

const DELIMITER_NAMES: Record<string, string> = { ",": "Comma", ";": "Semicolon", "\t": "Tab", "|": "Pipe" };

interface Props {
  accounts: Account[];
  profiles: Record<string, ImportMapping>;
}

export function ImportWizard({ accounts, profiles }: Props) {
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [fileName, setFileName] = useState("");
  const [csv, setCsv] = useState("");
  const [mapping, setMapping] = useState<ImportMapping | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [previewedFor, setPreviewedFor] = useState<string | null>(null);
  const [preview, runPreview, previewing] = useActionState(previewImport, { status: "idle" } as PreviewState);
  const [result, runFinal, importing] = useActionState(runImport, { status: "idle" } as ImportState);

  const table = useMemo(() => {
    if (!csv || !mapping) return [];
    try {
      return parseCsv(csv, mapping.delimiter);
    } catch {
      return [];
    }
  }, [csv, mapping]);
  const header = mapping?.hasHeader ? (table[0] ?? []) : [];
  const body = mapping?.hasHeader ? table.slice(1) : table;
  const width = Math.max(0, ...table.slice(0, 50).map((r) => r.length));
  const dateCheck = mapping ? detectDateFormat(body.slice(0, 200).map((r) => r[mapping.dateColumn] ?? "").filter((v) => v.trim() !== "")) : null;

  const signature = JSON.stringify({ accountId, fileName, csvLength: csv.length, mapping });
  const previewIsCurrent = preview.status === "ready" && previewedFor === signature;

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setFileError(null);
    setExcluded(new Set());
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setFileError("That file is larger than 5 MB. Export a shorter date range.");
      return;
    }
    const text = await file.text();
    try {
      const delimiter = detectDelimiter(text);
      const rows = parseCsv(text, delimiter);
      if (rows.length === 0) throw new CsvError("the file has no rows", 1);
      // Reuse this account's last mapping when the file still has the same shape.
      const saved = profiles[accountId];
      const fits = saved && saved.delimiter === delimiter && Math.max(...rows.slice(0, 20).map((r) => r.length)) > Math.max(saved.dateColumn, saved.payeeColumn, saved.amountColumn, saved.debitColumn, saved.creditColumn);
      setMapping(fits ? saved : guessMapping(rows, delimiter));
      setCsv(text);
      setFileName(file.name);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : "That file could not be read as CSV.");
      setCsv("");
      setMapping(null);
    }
  }

  const set = (patch: Partial<ImportMapping>) => mapping && setMapping({ ...mapping, ...patch });

  const columnOptions = Array.from({ length: width }, (_, i) => {
    const sample = body.find((r) => (r[i] ?? "").trim() !== "")?.[i] ?? "";
    const name = header[i]?.trim() || `Column ${i + 1}`;
    return { value: i, text: sample ? `${name} (e.g. ${sample.slice(0, 24)})` : name };
  });
  // A render function, not a component: defining a component inside another
  // would remount the <select> on every render and drop keyboard focus.
  const columnSelect = ({ value, onChange, optional = false, aria }: { value: number; onChange: (v: number) => void; optional?: boolean; aria: string }) => (
    <select value={value} onChange={(e) => onChange(Number(e.target.value))} className={`${input} w-full`} aria-label={aria}>
      {optional ? <option value={-1}>None</option> : value === -1 && <option value={-1}>Choose…</option>}
      {columnOptions.map((o) => (
        <option key={o.value} value={o.value}>
          {o.text}
        </option>
      ))}
    </select>
  );

  if (result.status === "done") {
    const account = accounts.find((a) => a.id === result.accountId);
    return (
      <div className="space-y-3 rounded-lg border border-emerald-300 bg-emerald-50 p-6 dark:border-emerald-900 dark:bg-emerald-950/40">
        <h2 className="text-lg font-semibold">
          Imported {result.imported} transaction{result.imported === 1 ? "" : "s"}
          {account ? ` into ${account.name}` : ""}.
        </h2>
        {result.skipped > 0 && <p className="text-sm">{result.skipped} row(s) were skipped as duplicates or by your choice.</p>}
        <p className="text-sm">Changed your mind? Use Undo under “Recent imports” below.</p>
        <div className="flex gap-4 text-sm">
          {account && (
            <Link href={`/accounts/${account.id}`} className="font-medium underline">
              Open {account.name}
            </Link>
          )}
          <button type="button" onClick={() => window.location.reload()} className="underline">
            Import another file
          </button>
        </div>
      </div>
    );
  }

  const selectedCount = preview.status === "ready" ? preview.rows.filter((r) => !r.duplicateOf && !excluded.has(r.line)).length : 0;

  return (
    <div className="space-y-6">
      <section className="grid gap-4 rounded-lg border border-neutral-200 p-4 sm:grid-cols-2 dark:border-neutral-800">
        <label className="space-y-1">
          <span className={label}>1. Account</span>
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className={`${input} w-full`}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
                {profiles[a.id] ? " (saved mapping)" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className={label}>2. CSV file exported from your bank</span>
          <input type="file" accept=".csv,.txt,text/csv" onChange={onFile} className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-neutral-200 file:px-3 file:py-1.5 dark:file:bg-neutral-800" />
          {fileError && <span className="block text-xs text-red-700 dark:text-red-400">{fileError}</span>}
        </label>
      </section>

      {mapping && (
        <section className="space-y-4 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
          <h2 className="text-sm font-semibold">3. Check the columns</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <span className={label}>Date column</span>
              {columnSelect({ aria: "Date column", value: mapping.dateColumn, onChange: (v) => set({ dateColumn: v }) })}
            </div>
            <label className="space-y-1">
              <span className={label}>Date format</span>
              <select value={mapping.dateFormat} onChange={(e) => set({ dateFormat: e.target.value as DateFormat })} className={`${input} w-full`}>
                {DATE_FORMATS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
              {dateCheck?.ambiguous && (
                <span className="block text-xs text-amber-700 dark:text-amber-400">
                  These dates could be read as {dateCheck.matches.join(" or ")}. Check one you know.
                </span>
              )}
              {dateCheck && dateCheck.matches.length === 0 && <span className="block text-xs text-red-700 dark:text-red-400">No format reads the dates in this column. Is it the right column?</span>}
              {dateCheck && dateCheck.matches.length > 0 && dateCheck.unreadable > 0 && (
                <span className="block text-xs text-neutral-500">{dateCheck.unreadable} date(s) can’t be read and will be skipped.</span>
              )}
            </label>
            <div className="space-y-1">
              <span className={label}>Payee / description</span>
              {columnSelect({ aria: "Payee column", value: mapping.payeeColumn, onChange: (v) => set({ payeeColumn: v }) })}
            </div>
            <div className="space-y-1">
              <span className={label}>Memo (optional)</span>
              {columnSelect({ aria: "Memo column", optional: true, value: mapping.memoColumn, onChange: (v) => set({ memoColumn: v }) })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <fieldset className="space-y-1">
              <legend className={label}>Amounts are in</legend>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" checked={mapping.amountMode === "single"} onChange={() => set({ amountMode: "single" })} /> One column (+/−)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" checked={mapping.amountMode === "split"} onChange={() => set({ amountMode: "split" })} /> Separate out / in columns
              </label>
            </fieldset>
            {mapping.amountMode === "single" ? (
              <div className="space-y-1">
                <span className={label}>Amount column</span>
                {columnSelect({ aria: "Amount column", value: mapping.amountColumn, onChange: (v) => set({ amountColumn: v }) })}
              </div>
            ) : (
              <>
                <div className="space-y-1">
                  <span className={label}>Money out (debit)</span>
                  {columnSelect({ aria: "Debit column", value: mapping.debitColumn, onChange: (v) => set({ debitColumn: v }) })}
                </div>
                <div className="space-y-1">
                  <span className={label}>Money in (credit)</span>
                  {columnSelect({ aria: "Credit column", value: mapping.creditColumn, onChange: (v) => set({ creditColumn: v }) })}
                </div>
              </>
            )}
            <div className="space-y-1 text-sm">
              <span className={label}>Options</span>
              {mapping.amountMode === "single" && (
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={mapping.invertSign} onChange={(e) => set({ invertSign: e.target.checked })} /> Purchases are positive numbers
                </label>
              )}
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={mapping.hasHeader} onChange={(e) => set({ hasHeader: e.target.checked })} /> First row is a header
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={mapping.cleanPayees} onChange={(e) => set({ cleanPayees: e.target.checked })} /> Tidy up bank descriptions
              </label>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <span className={label}>Separator</span>
              <select value={mapping.delimiter} onChange={(e) => set({ delimiter: e.target.value })} className={input}>
                {DELIMITERS.map((d) => (
                  <option key={d} value={d}>
                    {DELIMITER_NAMES[d]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2">
              <span className={label}>Decimal mark</span>
              <select value={mapping.decimalSeparator} onChange={(e) => set({ decimalSeparator: e.target.value as "." | "," })} className={input}>
                <option value=".">1,234.56</option>
                <option value=",">1.234,56</option>
              </select>
            </label>
          </div>

          <form action={runPreview} onSubmit={() => setPreviewedFor(signature)}>
            <input type="hidden" name="accountId" value={accountId} />
            <input type="hidden" name="csv" value={csv} />
            <input type="hidden" name="mapping" value={JSON.stringify(mapping)} />
            <button type="submit" disabled={previewing} className={primary}>
              {previewing ? "Checking…" : "4. Preview"}
            </button>
            {preview.status === "error" && previewedFor === signature && <span className="ml-3 text-sm text-red-700 dark:text-red-400">{preview.error}</span>}
          </form>
        </section>
      )}

      {previewIsCurrent && preview.status === "ready" && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <span>
              <strong>{preview.rows.filter((r) => !r.duplicateOf).length}</strong> new
            </span>
            <span className="text-neutral-500">{preview.rows.filter((r) => r.duplicateOf).length} already in {preview.accountName}</span>
            {preview.errors.length > 0 && <span className="text-red-700 dark:text-red-400">{preview.errors.length} can’t be read</span>}
          </div>

          {preview.errors.length > 0 && (
            <details className="rounded-lg border border-red-200 p-3 text-sm dark:border-red-900">
              <summary className="cursor-pointer text-red-700 dark:text-red-400">Rows that will be skipped</summary>
              <ul className="mt-2 space-y-1">
                {preview.errors.slice(0, 100).map((e) => (
                  <li key={e.line}>
                    Line {e.line}: {e.error}
                  </li>
                ))}
              </ul>
            </details>
          )}

          <div className="max-h-[28rem] overflow-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-neutral-50 text-left text-xs text-neutral-500 dark:bg-neutral-900">
                <tr>
                  <th className="px-3 py-2">
                    <span className="sr-only">Import</span>
                  </th>
                  <th className="px-3 py-2 font-medium">Line</th>
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">Payee</th>
                  <th className="px-3 py-2 font-medium">Category</th>
                  <th className="px-3 py-2 text-right font-medium">Amount</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {preview.rows.map((row) => {
                  const include = !row.duplicateOf && !excluded.has(row.line);
                  return (
                    <tr key={row.line} className={include ? "" : "text-neutral-400"}>
                      <td className="px-3 py-1.5">
                        <input
                          type="checkbox"
                          aria-label={`Import line ${row.line}`}
                          checked={include}
                          disabled={Boolean(row.duplicateOf)}
                          onChange={(e) => {
                            const next = new Set(excluded);
                            if (e.target.checked) next.delete(row.line);
                            else next.add(row.line);
                            setExcluded(next);
                          }}
                        />
                      </td>
                      <td className="px-3 py-1.5 tabular-nums text-neutral-500">{row.line}</td>
                      <td className="whitespace-nowrap px-3 py-1.5">{formatDisplayDate(row.date)}</td>
                      <td className="px-3 py-1.5">
                        {row.payee}
                        {row.memo && <span className="block max-w-72 truncate text-xs text-neutral-500">{row.memo}</span>}
                      </td>
                      <td className="px-3 py-1.5 text-neutral-600 dark:text-neutral-400">{row.categoryName ?? <span className="text-neutral-400">Uncategorized</span>}</td>
                      <td className="px-3 py-1.5 text-right">
                        <span className={`tabular-nums ${row.amount < 0 ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>
                          {formatAmount(row.amount, preview.currency)}
                        </span>
                      </td>
                      <td className="px-3 py-1.5 text-xs">
                        {row.duplicateOf ? (
                          <span title={`${row.duplicateOf.payee} on ${row.duplicateOf.date}`}>Already entered ({formatDisplayDate(row.duplicateOf.date)})</span>
                        ) : include ? (
                          <span className="text-emerald-700 dark:text-emerald-400">New</span>
                        ) : (
                          "Skipped"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <form action={runFinal} className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="accountId" value={accountId} />
            <input type="hidden" name="csv" value={csv} />
            <input type="hidden" name="fileName" value={fileName} />
            <input type="hidden" name="mapping" value={JSON.stringify(mapping)} />
            <input type="hidden" name="excluded" value={JSON.stringify([...excluded])} />
            <button type="submit" disabled={importing || selectedCount === 0} className={primary}>
              {importing ? "Importing…" : `5. Import ${selectedCount} transaction${selectedCount === 1 ? "" : "s"}`}
            </button>
            {result.status === "error" && <span role="alert" className="text-sm text-red-700 dark:text-red-400">{result.error}</span>}
          </form>
        </section>
      )}
    </div>
  );
}
