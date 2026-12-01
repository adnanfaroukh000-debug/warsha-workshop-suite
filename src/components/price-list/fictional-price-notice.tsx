import { translate as tr, useLanguage } from "@/lib/language";
export function FictionalPriceNotice() {
  useLanguage();
  return (
    <p role="status" className="banner-warm px-3 py-3 text-sm font-semibold">
      {tr(
        "الأسعار الافتراضية الأصلية التي لم تُعدّل: أسعار بيع خيالية للتجربة — غير معتمدة. القيم التي راجعتها من PDF مستقلة عنها.",
      )}
    </p>
  );
}
