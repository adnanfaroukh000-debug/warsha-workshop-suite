import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Calculator } from "lucide-react";
import { BrandMark } from "@/components/app/brand";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";
export const Route = createFileRoute("/")({
  head: () =>
    pageHead(
      "ورشة — التسعير والتكلفة الداخلية",
      "أداة داخلية للشركة لحساب تكلفة تصنيع القطعة من الخامات والمصنعية والمصاريف، وحفظ سعر البيع بشكل مستقل.",
    ),
  component: Landing,
});
function Landing() {
  const { status } = useSession();
  return (
    <div className="min-h-screen bg-background">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-7">
        <div className="flex items-center gap-3">
          <BrandMark />
          <span className="text-2xl font-bold">ورشة</span>
        </div>
        <Button asChild variant="outline">
          <Link to={status === "ready" ? "/overview" : "/auth"}>
            {status === "ready" ? "الدخول إلى ورشتك" : "تسجيل الدخول"}
          </Link>
        </Button>
      </header>
      <main className="mx-auto max-w-5xl px-5 py-14">
        <Calculator className="mb-8 h-10 w-10 text-brass" />
        <h1 className="max-w-2xl text-4xl font-bold leading-snug">ورشة — التسعير والتكلفة</h1>
        <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">
          أداة داخلية لفريق الشركة. سعر البيع شامل الربح، وتكلفة تصنيع القطعة محسوبة بشكل مستقل من
          الخامات والكميات والمصنعية والمصاريف.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild size="lg">
            <Link to="/demo">
              استكشف النسخة التجريبية
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link to="/auth">تسجيل الدخول</Link>
          </Button>
        </div>
        <p className="mt-5 text-sm text-muted-foreground">
          العرض ببيانات خيالية للقراءة فقط. الدخول للشركة بالدعوة والصلاحيات.
        </p>
        <div className="mt-16 grid gap-8 border-t border-border py-8 sm:grid-cols-2">
          <div>
            <h2 className="font-semibold">سعر البيع شامل الربح</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              أسعار البيع محفوظة للشركة وقابلة للتعديل من المالك والمحاسب.
            </p>
          </div>
          <div>
            <h2 className="font-semibold">تكلفة القطعة بدون الربح</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              وصفات مفصلة ووحدات صريحة، مع تكلفة حالية ولقطة محفوظة للمراجعة.
            </p>
          </div>
        </div>
      </main>
      <footer className="border-t border-border px-5 py-5 text-center text-xs text-muted-foreground">
        ورشة · استخدام داخلي للشركة · جنيه مصري
      </footer>
    </div>
  );
}
