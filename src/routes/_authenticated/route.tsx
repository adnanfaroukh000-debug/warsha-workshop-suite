import {
  createFileRoute,
  Navigate,
  Outlet,
  redirect,
} from "@tanstack/react-router";
import { MailWarning, RefreshCw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { BrandMarkLight } from "@/components/app/brand";
import { LanguageSwitch } from "@/components/app/language-switch";
import { Button } from "@/components/ui/button";
import { externalSupabase } from "@/integrations/external/client";
import { useSession } from "@/lib/session";
import { translate as tr, useLanguage } from "@/lib/language";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await externalSupabase.auth.getUser();
    if (!data.user) {
      throw redirect({ to: "/auth" });
    }
  },
  component: AuthenticatedGate,
});

function FullScreenLoader({
  label = tr("جارٍ تحميل مكتبي…"),
}: {
  label?: string;
}) {
  useLanguage();
  return (
    <div
      className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background"
      role="status"
    >
      <span
        className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary"
        aria-hidden="true"
      />
      <p className="text-sm text-muted-foreground">{tr(label)}</p>
    </div>
  );
}

function CenteredCard({ children }: { children: React.ReactNode }) {
  useLanguage();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-4 flex justify-end">
          <LanguageSwitch />
        </div>
        <div className="mb-8 flex flex-col items-center text-center">
          <BrandMarkLight className="h-12 w-12" />
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight">
            {tr("مكتبي")}
          </h1>
        </div>
        <div className="surface p-6 text-center sm:p-8">{children}</div>
      </div>
    </div>
  );
}

function VerifyEmailScreen({ email }: { email: string | null }) {
  useLanguage();
  const { signOut } = useSession();
  const [busy, setBusy] = useState(false);

  async function resend() {
    if (!email) return;
    setBusy(true);
    try {
      const { error } = await externalSupabase.auth.resend({
        type: "signup",
        email,
      });
      if (error) throw error;
      toast.success(tr("أعدنا إرسال رسالة التأكيد"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tr("تعذّر إعادة الإرسال"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <CenteredCard>
      <span className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-brass-soft text-brass">
        <MailWarning className="h-6 w-6" aria-hidden="true" />
      </span>
      <h2 className="mt-4 text-base font-bold">
        {tr("أكّد بريدك الإلكتروني أولاً")}
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        {tr("أرسلنا رابط تأكيد إلى ")}
        <span className="font-semibold text-foreground" dir="ltr">
          {email}
        </span>
        {tr(". افتح الرابط ثم عُد وسجّل الدخول.")}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button variant="outline" onClick={resend} disabled={busy || !email}>
          {tr("إعادة إرسال الرسالة")}
        </Button>
        <Button variant="ghost" onClick={() => void signOut()}>
          {tr("تسجيل الخروج")}
        </Button>
      </div>
    </CenteredCard>
  );
}

function AccessPendingScreen({ email }: { email: string | null }) {
  useLanguage();
  const { signOut, refresh } = useSession();
  const [busy, setBusy] = useState(false);

  async function checkAgain() {
    setBusy(true);
    try {
      await refresh();
      toast.info(tr("جرى التحقق من الدعوات مجدداً"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <CenteredCard>
      <span className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-primary-soft text-primary">
        <RefreshCw className="h-6 w-6" aria-hidden="true" />
      </span>
      <h2 className="mt-4 text-lg font-bold">{tr("حسابك جاهز")}</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        {tr("أنت مسجّل الدخول بالبريد ")}
        <span className="font-semibold text-foreground" dir="ltr">
          {email}
        </span>
        .
      </p>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        {tr(
          "بيانات الشركة تتطلّب دعوة من المالك أو الأدمن. بعد تسجيل دعوتك، اضغط «تحقق من الدعوة».",
        )}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button onClick={checkAgain} disabled={busy}>
          {busy ? tr("جارٍ التحقق…") : tr("تحقق من الدعوة")}
        </Button>
        <Button variant="ghost" onClick={() => void signOut()}>
          {tr("تسجيل الخروج")}
        </Button>
      </div>
    </CenteredCard>
  );
}

function AuthenticatedGate() {
  useLanguage();
  const { status, email, refresh } = useSession();

  if (status === "loading") return <FullScreenLoader />;
  if (status === "signed_out") return <Navigate to="/auth" replace />;
  if (status === "needs_verification")
    return <VerifyEmailScreen email={email} />;
  if (status === "error")
    return (
      <CenteredCard>
        <p role="alert">{tr("تعذّر التحقق من عضويتك؛ حاول مرة أخرى.")}</p>
        <Button className="mt-4" onClick={() => void refresh().catch(() => {})}>
          {tr("إعادة المحاولة")}
        </Button>
      </CenteredCard>
    );
  if (status === "no_membership") return <AccessPendingScreen email={email} />;
  return <Outlet />;
}
