import type { Row, SheetData } from "write-excel-file/universal";
import { egp, head, text } from "@/lib/projects/report-sheets";
import {
  KIND_LABELS,
  balanceLabel,
  type LedgerEntry,
  type StatementPeriod,
  type SupplierAccount,
} from "./model";
import { translate as tr } from "@/lib/language";

/** Statement export: all user text as String cells; signed money numeric; captured cutoff/version stated. */
export function statementSheet(
  acc: SupplierAccount,
  entries: LedgerEntry[],
  companyName: string,
  period?: StatementPeriod,
): SheetData {
  const coverage: Row[] = period
    ? [
        [
          text(
            tr(
              "الفترة حسب تاريخ المستند ({0} – {1})",
              period.from || tr("بلا حد"),
              period.to || tr("بلا حد"),
            ),
          ),
        ],
        [text(tr("حركات الفترة ({0})", tr(entries.length)))],
        [text(tr("الأرصدة المعروضة محسوبة على سجل الحساب الكامل."))],
      ]
    : [
        [
          text(
            entries.length < acc.version
              ? tr(
                  "يتضمن {0} من {1} حركة (المحمّل فقط).",
                  tr(entries.length),
                  tr(acc.version),
                )
              : tr("جميع الحركات ({0}).", tr(acc.version)),
          ),
        ],
      ];
  const rows: Row[] = [
    [head(tr("كشف حساب جوتن — سجل داخلي"))],
    [text(tr("الشركة")), text(companyName)],
    [text(tr("وقت القراءة")), text(acc.observed_at)],
    [text(tr("إصدار الحساب")), { type: Number, value: acc.version }],
    [text(tr("الرصيد الحالي (ج.م)")), egp(acc.balance_piastres)],
    [text(tr("الاتجاه")), text(tr(balanceLabel(acc.balance_piastres)))],
    [text(tr("موجب = علينا لجوتن، سالب = رصيد لصالحنا."))],
    ...coverage,
    [],
    [
      head(tr("رقم")),
      head(tr("النوع")),
      head(tr("المرجع")),
      head(tr("تاريخ المستند")),
      head(tr("الحركة (ج.م)")),
      head(tr("الرصيد بعدها (ج.م)")),
      head(tr("ملاحظة")),
      head(tr("وقت التسجيل")),
    ],
  ];
  for (const e of [...entries].sort((a, b) => a.ordinal - b.ordinal))
    rows.push([
      { type: Number, value: e.ordinal },
      text(tr(KIND_LABELS[e.kind]) + (e.reversed_by ? tr(" (معكوسة)") : "")),
      text(e.reference ?? ""),
      text(e.document_date),
      egp(e.delta_piastres),
      egp(e.balance_after_piastres),
      text(e.note ?? ""),
      text(e.created_at),
    ]);
  return rows;
}
