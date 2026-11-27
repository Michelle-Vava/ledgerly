import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { detectDelimiter, parseCsv } from "@/lib/csv";
import {
  cleanPayee,
  detectDateFormat,
  detectDecimalSeparator,
  findDuplicates,
  guessMapping,
  parseDateAs,
  parseRows,
  parseStoredMapping,
  toTransactions,
  type ImportMapping,
  type ParsedRow,
} from "./csv-import";
import { DEMO_ACCOUNT_IDS, generateDemoData } from "./demo-data";
import type { Transaction } from "./types";

describe("dates", () => {
  it.each([
    ["2026-11-26", "YYYY-MM-DD", "2026-11-26"],
    ["2026-11-26 14:03:00", "YYYY-MM-DD", "2026-11-26"],
    ["11/26/2026", "MM/DD/YYYY", "2026-11-26"],
    ["1/5/2026", "MM/DD/YYYY", "2026-01-05"],
    ["26/11/2026", "DD/MM/YYYY", "2026-11-26"],
    ["26.11.2026", "DD.MM.YYYY", "2026-11-26"],
    ["11/26/26", "MM/DD/YY", "2026-11-26"],
    ["2026/11/26", "YYYY/MM/DD", "2026-11-26"],
  ] as const)("reads %s as %s", (value, format, expected) => {
    expect(parseDateAs(value, format)).toBe(expected);
  });

  it("refuses impossible dates", () => {
    expect(parseDateAs("02/30/2026", "MM/DD/YYYY")).toBeNull();
    expect(parseDateAs("26/11/2026", "MM/DD/YYYY")).toBeNull();
    expect(parseDateAs("yesterday", "YYYY-MM-DD")).toBeNull();
  });

  it("detects the format and flags ambiguity", () => {
    expect(detectDateFormat(["11/26/2026", "12/01/2026"])).toMatchObject({ format: "MM/DD/YYYY", ambiguous: false });
    expect(detectDateFormat(["26/11/2026", "01/12/2026"])).toMatchObject({ format: "DD/MM/YYYY", ambiguous: false });
    expect(detectDateFormat(["03/04/2026", "05/06/2026"])).toMatchObject({ format: "MM/DD/YYYY", ambiguous: true, matches: ["MM/DD/YYYY", "DD/MM/YYYY"] });
    expect(detectDateFormat(["11/26/2026", "garbage", "11/27/2026"])).toMatchObject({ format: "MM/DD/YYYY", unreadable: 1 });
  });
});

describe("decimal separators and payees", () => {
  it("tells 1,234.56 from 1.234,56", () => {
    expect(detectDecimalSeparator(["-12.30", "1,234.56", "8"])).toBe(".");
    expect(detectDecimalSeparator(["-12,30", "1.234,56", "8"])).toBe(",");
    expect(detectDecimalSeparator(["100", "200"])).toBe(".");
  });

  it.each([
    ["POS PURCHASE CORNER PANTRY #1234 SPRINGFIELD", "Corner Pantry Springfield"],
    ["CHECKCARD 1125 LANTERN HARDWARE 0000123456", "Lantern Hardware"],
    ["DEBIT CARD PURCHASE XXXX4821 BLUE DOOR DINER 11/24", "Blue Door Diner"],
    ["SQ *DAILY GRIND CAFE", "Daily Grind Cafe"],
    ["Ironworks Gym", "Ironworks Gym"],
    ["   lots    of   spaces  ", "lots of spaces"],
    ["#1234", "#1234"],
    ["POS PURCHASE CVS #0213", "CVS"],
    ["H&M", "H&M"],
    ["RENT", "Rent"],
  ])("cleans %j to %j", (raw, expected) => {
    expect(cleanPayee(raw)).toBe(expected);
  });
});

describe("guessMapping and parseRows", () => {
  it("reads a typical US export with a header", () => {
    const rows = parseCsv("Posting Date,Description,Amount,Reference\n11/01/2026,RENT,-1450.00,R1\n11/02/2026,PAYROLL,2180.00,R2");
    const m = guessMapping(rows, ",");
    expect(m).toMatchObject({ hasHeader: true, dateColumn: 0, dateFormat: "MM/DD/YYYY", amountMode: "single", amountColumn: 2, payeeColumn: 1, memoColumn: 3, decimalSeparator: "." });
    expect(parseRows(rows, m, "USD").rows).toEqual([
      { line: 2, date: "2026-11-01", amount: -145000, payee: "Rent", memo: "R1" },
      { line: 3, date: "2026-11-02", amount: 218000, payee: "Payroll", memo: "R2" },
    ]);
  });

  it("reads a European export with separate debit and credit columns", () => {
    const text = "Datum;Text;Debit;Credit\n26.11.2026;Bäckerei Mitte;12,50;\n27.11.2026;Gehalt;;2.180,00";
    const rows = parseCsv(text, detectDelimiter(text));
    const m = guessMapping(rows, ";");
    expect(m).toMatchObject({ dateFormat: "DD.MM.YYYY", amountMode: "split", debitColumn: 2, creditColumn: 3, decimalSeparator: "," });
    expect(parseRows(rows, m, "EUR").rows.map((r) => [r.date, r.amount])).toEqual([
      ["2026-11-26", -1250],
      ["2026-11-27", 218000],
    ]);
  });

  it("guesses columns without a header from their contents", () => {
    const rows = parseCsv("2026-11-01,Corner Pantry,-42.50\n2026-11-02,Blue Door Diner,-18.00");
    expect(guessMapping(rows, ",")).toMatchObject({ hasHeader: false, dateColumn: 0, payeeColumn: 1, amountColumn: 2 });
  });

  it("can flip the sign for card exports and keeps the bank's wording", () => {
    const rows = parseCsv("date,description,amount\n2026-11-01,POS PURCHASE CORNER PANTRY #12,42.50");
    const m: ImportMapping = { ...guessMapping(rows, ","), invertSign: true };
    expect(parseRows(rows, m, "USD").rows[0]).toMatchObject({ amount: -4250, payee: "Corner Pantry", memo: "POS PURCHASE CORNER PANTRY #12" });
  });

  it("explains every row it can't read", () => {
    const rows = parseCsv("date,payee,amount\nbad,X,1\n2026-11-01,Y,abc\n2026-11-02,Z,0\n2026-11-03,,5\n2026-11-04,OK,5");
    const { rows: good, errors } = parseRows(rows, guessMapping(rows, ","), "USD");
    expect(good.map((r) => r.payee)).toEqual(["OK"]);
    expect(errors.map((e) => e.line)).toEqual([2, 3, 4, 5]);
    expect(errors[0].error).toMatch(/Date/);
    expect(errors[1].error).toMatch(/Amount/);
  });

  it("reads the sample file shipped with the app", () => {
    const text = readFileSync(path.join(process.cwd(), "public/samples/sample-bank-export.csv"), "utf8");
    const rows = parseCsv(text, detectDelimiter(text));
    const { rows: good, errors } = parseRows(rows, guessMapping(rows, ","), "USD");
    expect(good).toHaveLength(7);
    expect(errors).toHaveLength(2);
    expect(good.find((r) => r.line === 4)).toMatchObject({ payee: "Books & Beans, Downtown", amount: -1475 });
    expect(good.find((r) => r.line === 7)).toMatchObject({ amount: 1899 });
  });
});

describe("findDuplicates", () => {
  const demo = generateDemoData();
  const checking = demo.transactions.filter((t) => t.accountId === DEMO_ACCOUNT_IDS.checking);
  const row = (line: number, date: string, amount: number, payee: string): ParsedRow => ({ line, date, amount, payee, memo: "" });

  it("matches the same payment a few days apart under a different description", () => {
    const dupes = findDuplicates([row(2, "2026-11-02", -145000, "Maple Court Apts Online Pmt")], checking);
    expect(dupes.get(2)).toMatchObject({ date: "2026-11-01", payee: "Maple Court Apartments" });
  });

  it("does not match a different amount, a far date, or an unrelated payee", () => {
    expect(findDuplicates([row(2, "2026-11-01", -145001, "Maple Court")], checking).size).toBe(0);
    expect(findDuplicates([row(2, "2026-11-08", -145000, "Maple Court")], checking).size).toBe(0);
    expect(findDuplicates([row(2, "2026-11-01", -145000, "Someone Else")], checking).size).toBe(0);
  });

  it("claims each existing transaction only once", () => {
    const coffee: Transaction = { ...checking[0], id: "tx_coffee", date: "2026-11-24", amount: -475, payee: "Bean There" };
    const dupes = findDuplicates([row(2, "2026-11-24", -475, "Bean There"), row(3, "2026-11-24", -475, "Bean There")], [coffee]);
    expect([...dupes.keys()]).toEqual([2]);
  });
});

describe("toTransactions and stored mappings", () => {
  it("builds cleared rows with categories from the callback", () => {
    let n = 0;
    const txs = toTransactions(
      [{ line: 2, date: "2026-11-01", amount: -4250, payee: "Corner Pantry", memo: "" }],
      DEMO_ACCOUNT_IDS.card,
      { newId: () => `tx_${++n}`, now: "2026-11-26T00:00:00.000Z" },
      (tx, r) => (r.line === 2 && tx.payee === "Corner Pantry" ? "cat_groceries" : null),
    );
    expect(txs).toEqual([
      expect.objectContaining({ id: "tx_1", accountId: DEMO_ACCOUNT_IDS.card, amount: -4250, categoryId: "cat_groceries", status: "cleared", transferGroupId: null }),
    ]);
  });

  it("only accepts well-formed stored mappings", () => {
    const good = guessMapping(parseCsv("date,payee,amount\n2026-11-01,X,1"), ",");
    expect(parseStoredMapping(JSON.stringify(good))).toEqual(good);
    expect(parseStoredMapping("not json")).toBeNull();
    expect(parseStoredMapping(JSON.stringify({ ...good, dateFormat: "whenever" }))).toBeNull();
    expect(parseStoredMapping(JSON.stringify({ ...good, dateColumn: "0" }))).toBeNull();
    expect(parseStoredMapping(null)).toBeNull();
  });
});
