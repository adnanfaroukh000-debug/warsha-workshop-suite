/**
 * CSV export helpers. Cells are quoted and formula-injection is neutralized by
 * prefixing a leading =, +, - or @ with an apostrophe (spreadsheet apps treat
 * those as formula starters).
 */

export function csvCell(value: string | number | null | undefined): string {
  let s = value === null || value === undefined ? "" : String(value);
  const firstSignificant = Array.from(s).find(
    (ch) =>
      ch.charCodeAt(0) > 31 && !/[\s\u007f\u200b-\u200f\u202a-\u202e]/.test(ch),
  );
  if (
    (firstSignificant && "=+-@".includes(firstSignificant)) ||
    /^[\t\r\n]/.test(s)
  )
    s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

export function toCsv(
  headers: string[],
  rows: (string | number | null)[][],
): string {
  const lines = [
    headers.map(csvCell).join(","),
    ...rows.map((r) => r.map(csvCell).join(",")),
  ];
  // BOM so Excel opens the file as UTF-8 and Arabic renders correctly.
  return "﻿" + lines.join("\r\n");
}

export function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
