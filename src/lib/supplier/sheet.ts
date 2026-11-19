import type { Row, SheetData } from "write-excel-file/universal";
import { egp, head, text } from "@/lib/projects/report-sheets";
import { KIND_LABELS, balanceLabel, type LedgerEntry, type SupplierAccount } from "./model";
/** Statement export: all user text as String cells; signed money numeric; captured cutoff/version stated. */
export function statementSheet(acc: SupplierAccount, entries: LedgerEntry[], companyName: string): SheetData {
  const rows: Row[] = [[head("كشف حساب جوتن — سجل داخلي")], [text("الشركة"), text(companyName)], [text("وقت القراءة"), text(acc.observed_at)], [text("إصدار الحساب"), { type: Number, value: acc.version }],
    [text("الرصيد الحالي (ج.م)"), egp(acc.balance_piastres)], [text("الاتجاه"), text(balanceLabel(acc.balance_piastres))], [text("موجب = علينا لجوتن، سالب = رصيد لصالحنا.")],
    [text(entries.length < acc.version ? `يتضمن ${entries.length} من ${acc.version} حركة (المحمّل فقط).` : `جميع الحركات (${acc.version}).`)], [],
    [head("رقم"), head("النوع"), head("المرجع"), head("تاريخ المستند"), head("الحركة (ج.م)"), head("الرصيد بعدها (ج.م)"), head("ملاحظة"), head("وقت التسجيل")]];
  for (const e of [...entries].sort((a, b) => a.ordinal - b.ordinal))
    rows.push([{ type: Number, value: e.ordinal }, text(KIND_LABELS[e.kind] + (e.reversed_by ? " (معكوسة)" : "")), text(e.reference ?? ""), text(e.document_date), egp(e.delta_piastres), egp(e.balance_after_piastres), text(e.note ?? ""), text(e.created_at)]);
  return rows;
}
