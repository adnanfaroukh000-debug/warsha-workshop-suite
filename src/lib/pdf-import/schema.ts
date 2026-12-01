import { z } from "zod";
export const PDF_LIMITS = {
  bytes: 8 * 1024 * 1024,
  pages: 20,
  rows: 150,
} as const;
// Strict wire schema: required-but-nullable fields; local bounds validated separately.
export const extractionSchema = z
  .object({
    currency: z.string().nullable(),
    headers_clear: z.boolean(),
    warnings: z.array(z.string()),
    rows: z.array(
      z
        .object({
          name: z.string(),
          cost: z.string().nullable(),
          selling: z.string().nullable(),
          page: z.number(),
          warnings: z.array(z.string()),
        })
        .strict(),
    ),
  })
  .strict();
export type Extraction = z.infer<typeof extractionSchema>;
export function parseImportMoney(raw: string): number | null {
  let s = raw
    .trim()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0));
  if (s.includes("٬")) {
    if (!/^\d{1,3}(٬\d{3})*(?:[٫.]\d{1,2})?$/.test(s)) return null;
    s = s.replaceAll("٬", "");
  }
  s = s.replace("٫", ".");
  // A comma decimal is accepted only with one/two trailing digits; grouped comma input must be explicit.
  if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(",", ".");
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(s)) return null;
  const [whole, fraction = ""] = s.split(".");
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(amount) && amount <= 10_000_000_000
    ? amount
    : null;
}
export function validateExtraction(input: unknown, pages: number): Extraction {
  const v = extractionSchema.parse(input);
  if (
    !v.rows.length ||
    v.rows.length > PDF_LIMITS.rows ||
    v.warnings.length > 30 ||
    v.warnings.some((w) => w.length > 300) ||
    (v.currency !== null && v.currency.length > 30) ||
    v.rows.some(
      (r) =>
        !r.name.trim() ||
        r.name.length > 120 ||
        !Number.isInteger(r.page) ||
        r.page < 1 ||
        r.page > pages ||
        r.warnings.length > 20 ||
        r.warnings.some((w) => w.length > 300) ||
        [r.cost, r.selling].some((x) => x !== null && x.length > 80),
    )
  )
    throw new Error(
      "تعذّر استخراج صفوف صالحة؛ الملف فارغ أو غير مقروء أو يتجاوز الحدود.",
    );
  return v;
}
export function sameOriginRequest(request: Request): boolean {
  return (
    request.headers.get("origin") === new URL(request.url).origin &&
    request.headers.get("sec-fetch-site") === "same-origin"
  );
}
