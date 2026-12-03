import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { notifyPreviewOwner } from "@/lib/owner-alert";
import { Toaster } from "@/components/ui/sonner";
import { SessionProvider } from "@/lib/session";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { restoreLanguage, translate as tr, useLanguage } from "@/lib/language";

function NotFoundComponent() {
  useLanguage();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">
          {tr("الصفحة غير موجودة")}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {tr("الصفحة التي تبحث عنها غير موجودة أو تم نقلها.")}
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {tr("العودة للرئيسية")}
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  useLanguage();
  console.error("Page request failed");
  const router = useRouter();
  useEffect(() => {
    notifyPreviewOwner("runtime");
    reportLovableError(new Error("Page request failed"), {
      boundary: "tanstack_root_error_component",
    });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {tr("تعذّر تحميل الصفحة")}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {tr("حدث خطأ غير متوقع. حاول مرة أخرى أو عُد إلى الصفحة الرئيسية.")}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {tr("حاول مرة أخرى")}
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            {tr("العودة للرئيسية")}
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()(
  {
    head: () => ({
      // Never add og:image or twitter:image here: every page without its own would inherit it.
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1" },
        { title: tr("مكتبي — كل قطعة، حسابها واضح") },
        {
          name: "description",
          content: tr(
            "مكتبي: أداة داخلية لحساب تكلفة القطع من الخامات والمصنعية والمصاريف وحفظ سعر البيع بشكل مستقل.",
          ),
        },
        { name: "robots", content: "noindex, nofollow" },
        { property: "og:title", content: tr("مكتبي — كل قطعة، حسابها واضح") },
        {
          property: "og:description",
          content: tr(
            "مكتبي: أداة داخلية لحساب تكلفة القطع من الخامات والمصنعية والمصاريف وحفظ سعر البيع بشكل مستقل.",
          ),
        },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary_large_image" },
      ],
      links: [
        ...(import.meta.env.MODE === "warsha-isolated"
          ? []
          : [
              { rel: "preconnect", href: "https://fonts.googleapis.com" },
              {
                rel: "preconnect",
                href: "https://fonts.gstatic.com",
                crossOrigin: "anonymous" as const,
              },
              {
                rel: "stylesheet",
                href: "https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800&display=swap",
              },
            ]),
        {
          rel: "stylesheet",
          href: appCss,
        },
        { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
      ],
    }),
    shellComponent: RootShell,
    component: RootComponent,
    notFoundComponent: NotFoundComponent,
    errorComponent: ErrorComponent,
  },
);

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const language = useLanguage();
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  const previousLanguage = useRef(language);
  useEffect(restoreLanguage, []);
  useEffect(() => {
    if (language === previousLanguage.current) return;
    previousLanguage.current = language;
    void router.invalidate();
  }, [language, router]);
  useEffect(() => {
    if (import.meta.env.MODE !== "warsha-isolated") return;
    const notify = () => notifyPreviewOwner("runtime");
    window.addEventListener("error", notify);
    window.addEventListener("unhandledrejection", notify);
    return () => {
      window.removeEventListener("error", notify);
      window.removeEventListener("unhandledrejection", notify);
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
        <Outlet />
        <Toaster
          position="top-center"
          dir={language === "ar" ? "rtl" : "ltr"}
          richColors
        />
      </SessionProvider>
    </QueryClientProvider>
  );
}
