import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { MailCheck } from "lucide-react";
import { toast } from "sonner";

import { BrandMarkLight } from "@/components/app/brand";
import { LanguageSwitch } from "@/components/app/language-switch";
import { Field } from "@/components/app/fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { externalSupabase } from "@/integrations/external/client";
import { useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";
import {
  NEW_PASSWORD_HINT,
  NEW_PASSWORD_MIN_LENGTH,
  newPasswordError,
} from "@/lib/password-policy";
import { translate as tr, useLanguage } from "@/lib/language";

export const Route = createFileRoute("/auth")({
  head: () =>
    pageHead(
      tr("تسجيل الدخول"),
      tr("ادخل إلى مكتبي أو فعّل حسابك باستخدام دعوة."),
    ),
  component: AuthPage,
});

type Mode = "login" | "signup" | "forgot";

function AuthPage() {
  useLanguage();
  const { status, effectiveRole, isRealOwner, user } = useSession();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [validation, setValidation] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const checkingSession = status === "loading";

  useEffect(() => {
    if (
      status !== "ready" &&
      status !== "no_membership" &&
      status !== "needs_verification" &&
      !(status === "error" && user)
    )
      return;
    const destination =
      status === "ready" && isRealOwner && effectiveRole === "owner"
        ? "/owner-dashboard"
        : "/overview";
    void navigate({ to: destination, replace: true });
  }, [status, effectiveRole, isRealOwner, user, navigate]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || checkingSession) return;
    if (mode === "signup") {
      const error = newPasswordError(password, confirm);
      if (error) {
        setValidation(error);
        return;
      }
    }
    setValidation(null);
    setUnconfirmed(false);
    setBusy(true);
    try {
      if (mode === "login") {
        const { error } = await externalSupabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        toast.success(tr("أهلاً بك في مكتبي"));
      } else if (mode === "signup") {
        const { error } = await externalSupabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        setSentTo(email.trim());
      } else {
        const { error } = await externalSupabase.auth.resetPasswordForEmail(
          email.trim(),
          {
            redirectTo: `${window.location.origin}/reset-password`,
          },
        );
        if (error) throw error;
        setSentTo(email.trim());
      }
    } catch (err) {
      const msg =
        err &&
        typeof err === "object" &&
        "message" in err &&
        typeof err.message === "string"
          ? err.message
          : "";
      const code =
        err && typeof err === "object" && "code" in err ? err.code : null;
      if (code === "email_not_confirmed") {
        setUnconfirmed(true);
      } else if (
        mode === "signup" &&
        (code === "hook_rejected" || msg.includes("Invitation required"))
      ) {
        toast.error(
          tr("التسجيل يحتاج دعوة سارية للبريد ده من المالك أو الأدمن."),
        );
      } else if (
        code === "signup_disabled" ||
        code === "email_address_not_authorized"
      ) {
        toast.error(
          tr("خدمة التسجيل لا تقبل هذا البريد حاليًا. تواصل مع مسؤول الموقع."),
        );
      } else {
        toast.error(
          code === "invalid_credentials" ||
            msg.includes("Invalid login credentials")
            ? tr("البريد الإلكتروني أو كلمة المرور غير صحيحة")
            : tr("تعذّر إتمام الطلب؛ تحقق من البيانات وحاول مجددًا"),
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function resendConfirmation() {
    setBusy(true);
    try {
      const { error } = await externalSupabase.auth.resend({
        type: "signup",
        email: email.trim(),
      });
      if (error) throw error;
      setUnconfirmed(false);
      setMode("signup");
      setSentTo(email.trim());
    } catch {
      toast.error(tr("تعذّر إعادة الإرسال"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-4 flex justify-end">
          <LanguageSwitch />
        </div>
        <div className="mb-8 flex flex-col items-center text-center">
          <Link to="/" aria-label={tr("العودة للصفحة الرئيسية")}>
            <BrandMarkLight className="h-12 w-12" />
          </Link>
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight">
            {tr("مكتبي")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {tr("كل قطعة، حسابها واضح")}
          </p>
        </div>

        <div className="surface p-6 sm:p-8">
          {sentTo ? (
            <div className="flex flex-col items-center text-center">
              <span className="grid h-12 w-12 place-items-center rounded-xl bg-gain-soft text-gain">
                <MailCheck className="h-6 w-6" aria-hidden="true" />
              </span>
              <h2 className="mt-4 text-base font-bold">
                {tr("تحقق من بريدك الإلكتروني")}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {tr("أرسلنا رسالة إلى ")}
                <span className="font-semibold text-foreground" dir="ltr">
                  {sentTo}
                </span>
                .
                {mode === "signup"
                  ? tr(" افتح رابط التأكيد لتفعيل حسابك ثم سجّل الدخول.")
                  : tr(" افتح الرابط لتعيين كلمة مرور جديدة.")}
              </p>
              <Button
                variant="outline"
                className="mt-6"
                onClick={() => setSentTo(null)}
              >
                {tr("العودة")}
              </Button>
            </div>
          ) : (
            <>
              <div className="mb-6 grid grid-cols-3 gap-1 rounded-lg bg-muted p-1 text-sm font-semibold">
                {(
                  [
                    ["login", tr("دخول")],
                    ["signup", tr("حساب جديد")],
                    ["forgot", tr("نسيت كلمة المرور")],
                  ] as [Mode, string][]
                ).map(([m, label]) => (
                  <Button
                    key={m}
                    type="button"
                    variant="ghost"
                    disabled={busy || checkingSession}
                    onClick={() => {
                      setMode(m);
                      setPassword("");
                      setConfirm("");
                      setValidation(null);
                      setUnconfirmed(false);
                    }}
                    aria-pressed={mode === m}
                    className={
                      mode === m
                        ? "h-auto min-h-9 whitespace-normal rounded-md bg-card px-1 py-2 text-xs text-foreground shadow-sm sm:text-sm"
                        : "h-auto min-h-9 whitespace-normal rounded-md px-1 py-2 text-xs text-muted-foreground transition-colors hover:text-foreground sm:text-sm"
                    }
                  >
                    {tr(label)}
                  </Button>
                ))}
              </div>

              <form onSubmit={submit} className="space-y-4">
                <Field label={tr("البريد الإلكتروني")} htmlFor="auth-email">
                  <Input
                    id="auth-email"
                    type="email"
                    dir="ltr"
                    disabled={busy || checkingSession}
                    required
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setUnconfirmed(false);
                    }}
                    className="text-start"
                  />
                </Field>
                {mode !== "forgot" && (
                  <Field
                    label={tr("كلمة المرور")}
                    htmlFor="auth-password"
                    hint={mode === "signup" ? tr(NEW_PASSWORD_HINT) : undefined}
                  >
                    <PasswordInput
                      key={mode}
                      visibilityLabel={tr("كلمة المرور")}
                      id="auth-password"
                      dir="ltr"
                      required
                      minLength={
                        mode === "signup" ? NEW_PASSWORD_MIN_LENGTH : undefined
                      }
                      autoComplete={
                        mode === "login" ? "current-password" : "new-password"
                      }
                      value={password}
                      disabled={busy || checkingSession}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setValidation(null);
                      }}
                      className="text-start"
                    />
                  </Field>
                )}
                {mode === "signup" && (
                  <Field
                    label={tr("تأكيد كلمة المرور")}
                    htmlFor="auth-confirm"
                    hint={tr(NEW_PASSWORD_HINT)}
                  >
                    <PasswordInput
                      visibilityLabel={tr("تأكيد كلمة المرور")}
                      id="auth-confirm"
                      dir="ltr"
                      required
                      minLength={NEW_PASSWORD_MIN_LENGTH}
                      autoComplete="new-password"
                      value={confirm}
                      disabled={busy || checkingSession}
                      onChange={(e) => {
                        setConfirm(e.target.value);
                        setValidation(null);
                      }}
                      className="text-start"
                    />
                  </Field>
                )}
                {validation && (
                  <p role="alert" className="text-sm text-destructive">
                    {tr(validation)}
                  </p>
                )}
                {unconfirmed && (
                  <div className="space-y-2">
                    <p role="alert" className="text-sm">
                      {tr("أكّد بريدك الإلكتروني أولاً")}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void resendConfirmation()}
                    >
                      {tr("إعادة إرسال الرسالة")}
                    </Button>
                  </div>
                )}
                <Button
                  type="submit"
                  className="w-full"
                  disabled={busy || checkingSession}
                >
                  {busy || checkingSession
                    ? tr("لحظات…")
                    : mode === "login"
                      ? tr("تسجيل الدخول")
                      : mode === "signup"
                        ? tr("إنشاء الحساب")
                        : tr("إرسال رابط الاستعادة")}
                </Button>
              </form>

              {mode === "signup" && (
                <p className="mt-4 text-center text-[11px] leading-relaxed text-muted-foreground">
                  {tr(
                    "التسجيل بالدعوة فقط. استخدم نفس البريد اللي سجّله المالك أو الأدمن في الدعوة، وبعدها أكّد البريد.",
                  )}
                </p>
              )}
            </>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          <Link
            to="/demo"
            className="font-semibold text-primary hover:underline"
          >
            {tr("استكشف النسخة التجريبية")}
          </Link>{" "}
          {tr("بلا حساب — بيانات توضيحية للقراءة فقط.")}
        </p>
      </div>
    </div>
  );
}
