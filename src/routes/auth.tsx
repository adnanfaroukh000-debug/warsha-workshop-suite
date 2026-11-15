import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { MailCheck } from "lucide-react";
import { toast } from "sonner";

import { BrandMarkLight } from "@/components/app/brand";
import { Field } from "@/components/app/fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { externalSupabase } from "@/integrations/external/client";
import { useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";
import { NEW_PASSWORD_HINT, NEW_PASSWORD_MIN_LENGTH, newPasswordError } from "@/lib/password-policy";

export const Route = createFileRoute("/auth")({
  head: () => pageHead("تسجيل الدخول", "ادخل إلى ورشتك أو أنشئ حساباً جديداً."),
  component: AuthPage,
});

type Mode = "login" | "signup" | "forgot";

function AuthPage() {
  const { status } = useSession();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [validation, setValidation] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  if (status === "ready") {
    void navigate({ to: "/overview", replace: true });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (mode === "signup") {
      const error = newPasswordError(password, confirm);
      if (error) { setValidation(error); return; }
    }
    setValidation(null);
    setBusy(true);
    try {
      if (mode === "login") {
        const { error } = await externalSupabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        toast.success("أهلاً بك في ورشة");
        await navigate({ to: "/overview", replace: true });
      } else if (mode === "signup") {
        const { error } = await externalSupabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        setSentTo(email.trim());
      } else {
        const { error } = await externalSupabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        setSentTo(email.trim());
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      toast.error(
        msg.includes("Invalid login credentials")
          ? "البريد الإلكتروني أو كلمة المرور غير صحيحة"
          : "تعذّر إتمام الطلب؛ تحقق من البيانات وحاول مجددًا",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <Link to="/" aria-label="العودة للصفحة الرئيسية">
            <BrandMarkLight className="h-12 w-12" />
          </Link>
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight">ورشة</h1>
          <p className="mt-1 text-sm text-muted-foreground">كل قطعة، حسابها واضح</p>
        </div>

        <div className="surface p-6 sm:p-8">
          {sentTo ? (
            <div className="flex flex-col items-center text-center">
              <span className="grid h-12 w-12 place-items-center rounded-xl bg-gain-soft text-gain">
                <MailCheck className="h-6 w-6" aria-hidden="true" />
              </span>
              <h2 className="mt-4 text-base font-bold">تحقق من بريدك الإلكتروني</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                أرسلنا رسالة إلى <span className="font-semibold text-foreground" dir="ltr">{sentTo}</span>.
                {mode === "signup"
                  ? " افتح رابط التأكيد لتفعيل حسابك ثم سجّل الدخول."
                  : " افتح الرابط لتعيين كلمة مرور جديدة."}
              </p>
              <Button variant="outline" className="mt-6" onClick={() => setSentTo(null)}>
                العودة
              </Button>
            </div>
          ) : (
            <>
              <div className="mb-6 grid grid-cols-3 gap-1 rounded-lg bg-muted p-1 text-sm font-semibold">
                {(
                  [
                    ["login", "دخول"],
                    ["signup", "حساب جديد"],
                    ["forgot", "نسيت كلمة المرور"],
                  ] as [Mode, string][]
                ).map(([m, label]) => (
                  <Button
                    key={m}
                    type="button"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => { setMode(m); setPassword(""); setConfirm(""); setValidation(null); }}
                    aria-pressed={mode === m}
                    className={
                      mode === m
                        ? "h-auto min-h-9 whitespace-normal rounded-md bg-card px-1 py-2 text-xs text-foreground shadow-sm sm:text-sm"
                        : "h-auto min-h-9 whitespace-normal rounded-md px-1 py-2 text-xs text-muted-foreground transition-colors hover:text-foreground sm:text-sm"
                    }
                  >
                    {label}
                  </Button>
                ))}
              </div>

              <form onSubmit={submit} className="space-y-4">
                <Field label="البريد الإلكتروني" htmlFor="auth-email">
                  <Input
                    id="auth-email"
                    type="email"
                    dir="ltr"
                    required
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="text-start"
                  />
                </Field>
                {mode !== "forgot" && (
                  <Field
                    label="كلمة المرور"
                    htmlFor="auth-password"
                    hint={mode === "signup" ? NEW_PASSWORD_HINT : undefined}
                  >
                    <PasswordInput
                      key={mode}
                      visibilityLabel="كلمة المرور"
                      id="auth-password"
                      dir="ltr"
                      required
                      minLength={mode === "signup" ? NEW_PASSWORD_MIN_LENGTH : undefined}
                      autoComplete={mode === "login" ? "current-password" : "new-password"}
                      value={password}
                      disabled={busy}
                      onChange={(e) => { setPassword(e.target.value); setValidation(null); }}
                      className="text-start"
                    />
                  </Field>
                )}
                {mode === "signup" && (
                  <Field label="تأكيد كلمة المرور" htmlFor="auth-confirm" hint={NEW_PASSWORD_HINT}>
                    <PasswordInput visibilityLabel="تأكيد كلمة المرور" id="auth-confirm" dir="ltr" required
                      minLength={NEW_PASSWORD_MIN_LENGTH} autoComplete="new-password"
                      value={confirm} disabled={busy}
                      onChange={(e) => { setConfirm(e.target.value); setValidation(null); }}
                      className="text-start" />
                  </Field>
                )}
                {validation && <p role="alert" className="text-sm text-destructive">{validation}</p>}
                <Button type="submit" className="w-full" disabled={busy}>
                  {busy
                    ? "لحظات…"
                    : mode === "login"
                      ? "تسجيل الدخول"
                      : mode === "signup"
                        ? "إنشاء الحساب"
                        : "إرسال رابط الاستعادة"}
                </Button>
              </form>

              {mode === "signup" && (
                <p className="mt-4 text-center text-[11px] leading-relaxed text-muted-foreground">
                  إنشاء حساب لا يمنح وصولاً تلقائياً — يجب أن يدعوك مالك شركة لتنضم إلى ورشته.
                </p>
              )}
            </>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          <Link to="/demo" className="font-semibold text-primary hover:underline">
            استكشف النسخة التجريبية
          </Link>{" "}
          بلا حساب — بيانات توضيحية للقراءة فقط.
        </p>
      </div>
    </div>
  );
}
