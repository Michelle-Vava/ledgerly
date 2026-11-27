import { describe, expect, it } from "vitest";
import { CsvError, detectDelimiter, parseCsv, toCsv } from "./csv";
import { Rng } from "./random";

describe("parseCsv", () => {
  it("splits simple rows and skips blank lines", () => {
    expect(parseCsv("a,b,c\n1,2,3\n\n")).toEqual([
      ["a", "b", "c"],
      ["1", "2", "3"],
    ]);
  });

  it("handles quotes, doubled quotes, delimiters and line breaks inside quotes", () => {
    const text = 'date,payee,amount\n2026-11-01,"SMITH, JOHN",-5\n2026-11-02,"He said ""hi""",1\n2026-11-03,"two\nlines",2';
    expect(parseCsv(text)).toEqual([
      ["date", "payee", "amount"],
      ["2026-11-01", "SMITH, JOHN", "-5"],
      ["2026-11-02", 'He said "hi"', "1"],
      ["2026-11-03", "two\nlines", "2"],
    ]);
  });

  it("accepts CRLF, CR, a BOM and empty fields", () => {
    expect(parseCsv("﻿a;b;\r\n1;;3\r4;5;6", ";")).toEqual([
      ["a", "b", ""],
      ["1", "", "3"],
      ["4", "5", "6"],
    ]);
  });

  it("keeps a stray quote in the middle of an unquoted field", () => {
    expect(parseCsv('Joe\'s 12" pizza,5')).toEqual([['Joe\'s 12" pizza', "5"]]);
  });

  it("reports an unclosed quote with its line", () => {
    expect(() => parseCsv('a,b\n1,"never closed\n2,3')).toThrow(CsvError);
    expect(() => parseCsv('a,b\n1,"never closed\n2,3')).toThrow(/Line 2/);
  });

  it("round-trips anything toCsv writes", () => {
    const rng = new Rng(3);
    const alphabet = ['a', 'B', ',', '"', '\n', ' ', ';', '1', 'é'];
    for (let i = 0; i < 200; i++) {
      const rows = Array.from({ length: rng.int(1, 5) }, () =>
        Array.from({ length: 3 }, () => Array.from({ length: rng.int(1, 6) }, () => rng.pick(alphabet)).join("")),
      );
      expect(parseCsv(toCsv(rows))).toEqual(rows);
    }
  });
});

describe("detectDelimiter", () => {
  it("picks the separator that gives consistent columns", () => {
    expect(detectDelimiter("a,b,c\n1,2,3")).toBe(",");
    expect(detectDelimiter("Datum;Betrag;Text\n26.11.2026;-12,50;Bäckerei, Mitte")).toBe(";");
    expect(detectDelimiter("a\tb\n1\t2")).toBe("\t");
    expect(detectDelimiter('date|payee\n2026-01-01|"x, y"')).toBe("|");
  });
});
