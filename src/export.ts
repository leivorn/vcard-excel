// Contact table → .xlsx (write-excel-file, MIT) with a bold, frozen header row.

import type { ContactTable } from "./vcard";

export async function tableToXlsx(t: ContactTable): Promise<Blob> {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const keep = t.headers.map((_, i) => t.rows.some((r) => r[i])); // drop columns that are empty everywhere
  const headers = t.headers.filter((_, i) => keep[i]);
  const rows = t.rows.map((r) => r.filter((_, i) => keep[i]));
  const data = [
    headers.map((h) => ({ value: h, fontWeight: "bold" as const, backgroundColor: "#E9E6FF" })),
    ...rows.map((r) => r.map((v) => (v ? { value: v, type: String } : null))),
  ];
  const widths = headers.map((h, i) => ({ width: Math.min(48, Math.max(10, h.length + 2, ...rows.slice(0, 200).map((r) => (r[i] ?? "").split("\n")[0].length + 2))) }));
  return writeXlsxFile(data as never, { columns: widths, stickyRowsCount: 1, sheet: "Contacts" }).toBlob();
}
