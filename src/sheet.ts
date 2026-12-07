// Spreadsheet input for the Excel → vCard converter: .xlsx through read-excel-file
// (MIT), .csv/.tsv through our own reader. Every cell comes back as text.

import { decodeText, parseCsv } from "./vcard";

export interface SheetTable {
  name: string;
  rows: string[][];
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  if (typeof v === "number") return Number.isInteger(v) && Math.abs(v) > 1e9 ? v.toFixed(0) : String(v);
  return String(v).trim();
}

/** `charset` forces how a CSV is decoded (the default is UTF-8, else a guess). */
export async function readSheets(file: File, charset?: string): Promise<SheetTable[]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (isZip) {
    const { default: readXlsxFile } = await import("read-excel-file/browser");
    const sheets = await readXlsxFile(bytes);
    return sheets.map((s) => ({ name: s.sheet, rows: s.data.map((r) => r.map(cellText)) })).filter((s) => s.rows.length);
  }
  return [{ name: file.name, rows: parseCsv(decodeText(bytes, charset)).map((r) => r.map((c) => c.trim())) }];
}

/** Spread rows so every row has the same number of columns. */
export function rectangular(rows: string[][]) {
  const w = rows.reduce((m, r) => Math.max(m, r.length), 0);
  return rows.map((r) => (r.length < w ? [...r, ...Array(w - r.length).fill("")] : r));
}
