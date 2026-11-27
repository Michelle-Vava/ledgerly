/**
 * A small RFC 4180 CSV parser.
 *
 * Handles quoted fields, doubled quotes inside quotes ("" -> "), line breaks
 * inside quoted fields, CRLF / LF / CR line endings, a UTF-8 byte order mark,
 * and any single-character delimiter. Bank exports break naive
 * `line.split(",")` parsers constantly: a payee like "SMITH, JOHN" is enough.
 */

export const DELIMITERS = [",", ";", "\t", "|"] as const;
export type Delimiter = (typeof DELIMITERS)[number];

export class CsvError extends Error {
  constructor(
    message: string,
    public readonly line: number,
  ) {
    super(`Line ${line}: ${message}`);
    this.name = "CsvError";
  }
}

export function parseCsv(text: string, delimiter: string = ","): string[][] {
  if (delimiter.length !== 1 || delimiter === '"' || delimiter === "\n" || delimiter === "\r") {
    throw new RangeError(`Invalid delimiter ${JSON.stringify(delimiter)}`);
  }
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let fieldStarted = false;
  let line = 1;
  let quoteOpenedOnLine = 0;

  const endField = () => {
    row.push(field);
    field = "";
    fieldStarted = false;
  };
  const endRow = () => {
    endField();
    // Skip lines that are completely empty (common at the end of exports).
    if (!(row.length === 1 && row[0] === "")) rows.push(row);
    row = [];
  };

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\n") line++;
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      if (fieldStarted && field.trim() !== "") {
        // A quote in the middle of an unquoted field: keep it literally, as most banks expect.
        field += ch;
        continue;
      }
      field = "";
      inQuotes = true;
      fieldStarted = true;
      quoteOpenedOnLine = line;
    } else if (ch === delimiter) {
      endField();
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      endRow();
      line++;
    } else {
      field += ch;
      fieldStarted = true;
    }
  }
  if (inQuotes) throw new CsvError("a quoted field is never closed", quoteOpenedOnLine);
  if (field !== "" || row.length > 0) endRow();
  return rows;
}

/**
 * Guesses the delimiter from the first few lines: the candidate that splits
 * them into the same number of columns, most often, with the most columns.
 */
export function detectDelimiter(text: string): Delimiter {
  const sample = text.split(/\r\n|\n|\r/).slice(0, 20).join("\n");
  let best: { delimiter: Delimiter; score: number } = { delimiter: ",", score: -1 };
  for (const delimiter of DELIMITERS) {
    let rows: string[][];
    try {
      rows = parseCsv(sample, delimiter);
    } catch {
      continue;
    }
    if (rows.length === 0) continue;
    const counts = new Map<number, number>();
    for (const r of rows) counts.set(r.length, (counts.get(r.length) ?? 0) + 1);
    const [columns, agreeing] = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
    if (columns < 2) continue;
    const score = agreeing * 100 + columns;
    if (score > best.score) best = { delimiter, score };
  }
  return best.delimiter;
}

/** Quotes a value for writing into a CSV file, only when needed. */
export function csvField(value: string, delimiter: string = ","): string {
  return /["\r\n]/.test(value) || value.includes(delimiter) || /^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function toCsv(rows: readonly (readonly string[])[], delimiter: string = ","): string {
  return rows.map((r) => r.map((v) => csvField(v, delimiter)).join(delimiter)).join("\r\n") + "\r\n";
}
