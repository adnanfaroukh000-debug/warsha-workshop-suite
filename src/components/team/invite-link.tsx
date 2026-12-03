import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { translate as tr } from "@/lib/language";

export function InviteLink({
  disabled,
  onMessage,
}: {
  disabled: boolean;
  onMessage: (message: string) => void;
}) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        new URL("/auth", window.location.origin).href,
      );
      onMessage(
        tr("نُسخ رابط التسجيل؛ شاركه مع الموظف ليُنشئ حسابه ويؤكد بريده بنفسه"),
      );
    } catch {
      onMessage(
        tr("تعذّر النسخ؛ رابط التسجيل: {0}/auth", window.location.origin),
      );
    }
  }
  return (
    <Button
      type="button"
      className="mt-3"
      variant="outline"
      disabled={disabled}
      onClick={() => void copy()}
    >
      <Copy className="size-4" />
      {tr("نسخ رابط التسجيل")}
    </Button>
  );
}
