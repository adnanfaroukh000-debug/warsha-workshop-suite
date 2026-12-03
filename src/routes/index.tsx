import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Calculator } from "lucide-react";
import { BrandMark } from "@/components/app/brand";
import { LanguageSwitch } from "@/components/app/language-switch";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";
import { translate as tr, translateIn, useLanguage } from "@/lib/language";

export const Route = createFileRoute("/")({
  head: () =>
    pageHead(
      tr("مكتبي — التسعير والتكلفة الداخلية"),
      tr(
        "أداة داخلية للشركة لحساب تكلفة تصنيع القطعة من الخامات والمصنعية والمصاريف، وحفظ سعر البيع بشكل مستقل.",
      ),
    ),
  component: Landing,
});
function Landing() {
  const language = useLanguage();
  const tr = (text: string) => translateIn(language, text);
  const { status } = useSession();
  return (
    <div className="min-h-screen bg-background">
      <header className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-7">
        <div className="flex items-center gap-3">
          <BrandMark />
          <span className="text-2xl font-bold">{tr("مكتبي")}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <LanguageSwitch />
          <Button asChild variant="outline">
            <Link to={status === "ready" ? "/overview" : "/auth"}>
              {status === "ready" ? tr("الدخول إلى مكتبي") : tr("تسجيل الدخول")}
            </Link>
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-5 py-14">
        <Calculator className="mb-8 h-10 w-10 text-brass" />
        <h1 className="max-w-2xl text-4xl font-bold leading-snug">
          {tr("مكتبي — التسعير والتكلفة")}
        </h1>
        <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">
          {tr(
            "أداة داخلية لفريق الشركة. سعر البيع شامل الربح، وتكلفة تصنيع القطعة محسوبة بشكل مستقل من الخامات والكميات والمصنعية والمصاريف.",
          )}
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild size="lg">
            <Link to="/demo">
              {tr("استكشف النسخة التجريبية")}
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link to="/auth">{tr("تسجيل الدخول")}</Link>
          </Button>
        </div>
        <p className="mt-5 text-sm text-muted-foreground">
          {tr(
            "العرض ببيانات خيالية للقراءة فقط. الدخول للشركة بالدعوة والصلاحيات.",
          )}
        </p>
        <div className="mt-16 grid gap-8 border-t border-border py-8 sm:grid-cols-2">
          <div>
            <h2 className="font-semibold">{tr("سعر البيع شامل الربح")}</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              {tr(
                "أسعار البيع محفوظة للشركة وقابلة للتعديل من المالك والمحاسب.",
              )}
            </p>
          </div>
          <div>
            <h2 className="font-semibold">{tr("تكلفة القطعة بدون الربح")}</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              {tr(
                "وصفات مفصلة ووحدات صريحة، مع تكلفة حالية ولقطة محفوظة للمراجعة.",
              )}
            </p>
          </div>
        </div>
      </main>
      <footer className="border-t border-border px-5 py-5 text-center text-xs text-muted-foreground">
        {tr("مكتبي · استخدام داخلي للشركة · جنيه مصري")}
      </footer>
    </div>
  );
}
