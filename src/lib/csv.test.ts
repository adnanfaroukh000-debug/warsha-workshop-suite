import { describe, expect, it } from "vitest";

import { csvCell, toCsv } from "./csv";

describe("csvCell", () => {
  it("quotes every cell and doubles inner quotes", () => {
    expect(csvCell('عميل "VIP"')).toBe('"عميل ""VIP"""');
  });

  it("neutralizes formula injection for =, +, -, @", () => {
    expect(csvCell("=SUM(A1:A2)")).toBe('"\'=SUM(A1:A2)"');
    expect(csvCell("+20100")).toBe('"\'+20100"');
    expect(csvCell("-50")).toBe('"\'-50"');
    expect(csvCell("@cmd")).toBe('"\'@cmd"');
  });

  it("leaves ordinary text and numbers untouched", () => {
    expect(csvCell("برواز مرآة")).toBe('"برواز مرآة"');
    expect(csvCell(1250)).toBe('"1250"');
  });

  it("renders null/undefined as an empty quoted cell", () => {
    expect(csvCell(null)).toBe('""');
    expect(csvCell(undefined)).toBe('""');
  });
});

describe("toCsv", () => {
  it("starts with a UTF-8 BOM and joins rows with CRLF", () => {
    const csv = toCsv(
      ["أ", "ب"],
      [
        [1, 2],
        [3, 4],
      ],
    );
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("\r\n");
    expect(csv.split("\r\n")).toHaveLength(3);
  });
});
