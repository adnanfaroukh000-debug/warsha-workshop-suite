import { Languages } from "lucide-react";
import { Button } from "@/components/ui/button";
import { setLanguage, useLanguage } from "@/lib/language";

export function LanguageSwitch() {
  const language = useLanguage();
  const target = language === "ar" ? "en" : "ar";
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="shrink-0 print:hidden"
      lang={target}
      aria-label={
        language === "ar" ? "Switch to English" : "التبديل إلى العربية"
      }
      onClick={() => setLanguage(target)}
    >
      <Languages className="size-4" aria-hidden="true" />
      {language === "ar" ? "English" : "العربية"}
    </Button>
  );
}
