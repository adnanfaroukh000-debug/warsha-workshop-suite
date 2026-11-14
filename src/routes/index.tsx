import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Calculator, Factory, ShieldCheck, Sparkles, Warehouse } from "lucide-react";

import { BrandMark } from "@/components/app/brand";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/")({
  head: () =>
    pageHead(
      "كل قطعة، حسابها واضح",
      "ورشة: إدارة تكاليف وإنتاج ومبيعات ورش الديكور — مخزون بالكميات للجميع، ومالية محمية بصلاحيات دقيقة.",
    ),
  component: Landing,
});

const FEATURES = [
  {
    icon: Calculator,
    title: "تكلفة القطعة الحقيقية",
    text: "خامات بالمتوسط المرجّح، مصنعية ومصاريف محمّلة — وسعر بيع مبني على رقم لا على تخمين.",
  },
  {
    icon: Warehouse,
    title: "مخزون يفهمه الجميع",
    text: "كل فريق الورشة يرى الكميات وحدود التنبيه، بينما تبقى القيم المالية للمالك والمحاسب فقط.",
  },
  {
    icon: Factory,
    title: "إنتاج بلا ازدواج",
    text: "أمر التشغيل يستهلك الخامات مرة واحدة عند إنشائه، ويضيف المنتج الجاهز مرة واحدة عند اكتماله.",
  },
  {
    icon: ShieldCheck,
    title: "صلاحيات وسجل تدقيق",
    text: "أربعة أدوار واضحة، دعوات بالبريد فقط، وكل حركة مسجلة باسم من قام بها ولا تُعدّل أبداً.",
  },
];

function Landing() {
  const { status } = useSession();
  const signedIn = status === "ready";

  return (
    <div className="min-h-screen bg-background">
      <section className="hero-midnight text-primary-foreground">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6 lg:px-10">
          <div className="flex items-center gap-3">
            <BrandMark />
            <span className="text-xl font-extrabold tracking-tight">ورشة</span>
          </div>
          <Button asChild variant="outline" className="border-white/25 bg-transparent text-primary-foreground hover:bg-white/10 hover:text-primary-foreground">
            <Link to={signedIn ? "/overview" : "/auth"}>{signedIn ? "الدخول إلى ورشتك" : "تسجيل الدخول"}</Link>
          </Button>
        </div>

        <div className="mx-auto max-w-6xl px-4 pb-20 pt-14 sm:px-6 sm:pt-20 lg:px-10">
          <div className="max-w-2xl">
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/5 px-3.5 py-1.5 text-xs font-semibold text-sidebar-primary">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              لورش الديكور والأثاث الصغيرة في مصر
            </p>
            <h1 className="text-4xl font-extrabold leading-[1.25] tracking-tight sm:text-5xl sm:leading-[1.2]">
              كل قطعة تخرج من ورشتك،
              <span className="text-sidebar-primary"> حسابها واضح</span>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-white/70 sm:text-lg">
              خامات وتوريد وإنتاج ومبيعات في مكان واحد — بتكلفة فعلية مجمّدة لحظة الإنتاج، ومجمل ربح محسوب من
              سجلاتك الحقيقية، لا من أرقام تقديرية.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg" className="bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary/90">
                <Link to="/demo">
                  استكشف النسخة التجريبية
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
              <Button
                asChild
                size="lg"
                variant="outline"
                className="border-white/25 bg-transparent text-primary-foreground hover:bg-white/10 hover:text-primary-foreground"
              >
                <Link to={signedIn ? "/overview" : "/auth"}>{signedIn ? "الدخول إلى ورشتك" : "تسجيل الدخول"}</Link>
              </Button>
            </div>
            <p className="mt-4 text-xs text-white/50">
              النسخة التجريبية للقراءة فقط وتعرض بيانات توضيحية خيالية — لا تحتاج حساباً.
            </p>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-10">
        <h2 className="text-center text-2xl font-extrabold tracking-tight sm:text-3xl">مبنية لطريقة شغل الورشة</h2>
        <p className="mx-auto mt-3 max-w-xl text-center text-sm leading-relaxed text-muted-foreground">
          لا أرقام وهمية ولا لوحات استعراضية — كل رقم تراه محسوب من حركة مسجلة فعلياً في ورشتك.
        </p>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <div key={f.title} className="surface p-5">
              <span className="grid h-10 w-10 place-items-center rounded-lg bg-brass-soft text-brass">
                <f.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <h3 className="mt-4 text-sm font-bold">{f.title}</h3>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 py-6 text-xs text-muted-foreground sm:flex-row sm:px-6 lg:px-10">
          <span>ورشة — إدارة تكاليف وإنتاج ومبيعات ورش الديكور</span>
          <span>المبالغ بالجنيه المصري، والتواريخ بتوقيت القاهرة</span>
        </div>
      </footer>
    </div>
  );
}
