import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import { BrandMarkLight } from "@/components/app/brand";
import { LanguageSwitch } from "@/components/app/language-switch";
import { Field } from "@/components/app/fields";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { externalSupabase } from "@/integrations/external/client";
import { pageHead } from "@/lib/seo";
import { verifyRecoverySession } from "@/lib/recovery";
import { safeError } from "@/lib/safe-errors";
import {
  NEW_PASSWORD_HINT,
  NEW_PASSWORD_MIN_LENGTH,
  newPasswordError,
} from "@/lib/password-policy";
import { translate as tr, useLanguage } from "@/lib/language";

export const Route = createFileRoute("/reset-password")({
  head: () =>
    pageHead(
      tr("تعيين كلمة مرور جديدة"),
      tr("عيّن كلمة مرور جديدة لحسابك في مكتبي."),
    ),
  component: ResetPassword,
});

function ResetPassword() {
  useLanguage();
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [validation, setValidation] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function initialize() {
      const verified = await verifyRecoverySession();
      if (active) setReady(verified);
    }
    const {
      data: { subscription },
    } = externalSupabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setTimeout(() => void initialize(), 0);
    });
    void initialize();
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    const error = newPasswordError(password, confirm);
    if (error) {
      setValidation(error);
      return;
    }
    setValidation(null);
    setBusy(true);
    try {
      const { error } = await externalSupabase.auth.updateUser({ password });
      if (error) throw safeError(error);
      toast.success(tr("تم تعيين كلمة المرور الجديدة"));
      await navigate({ to: "/overview", replace: true });
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : tr("تعذّر تعيين كلمة المرور"),
      );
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
            {tr("كلمة مرور جديدة")}
          </h1>
        </div>
        <div className="surface p-6 sm:p-8">
          {ready ? (
            <form onSubmit={submit} className="space-y-4">
              <Field
                label={tr("كلمة المرور الجديدة")}
                htmlFor="new-password"
                hint={tr(NEW_PASSWORD_HINT)}
              >
                <PasswordInput
                  visibilityLabel={tr("كلمة المرور الجديدة")}
                  id="new-password"
                  dir="ltr"
                  required
                  minLength={NEW_PASSWORD_MIN_LENGTH}
                  autoComplete="new-password"
                  value={password}
                  disabled={busy}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setValidation(null);
                  }}
                  className="text-start"
                />
              </Field>
              <Field
                label={tr("تأكيد كلمة المرور")}
                htmlFor="confirm-password"
                hint={tr(NEW_PASSWORD_HINT)}
              >
                <PasswordInput
                  visibilityLabel={tr("تأكيد كلمة المرور")}
                  id="confirm-password"
                  dir="ltr"
                  required
                  minLength={NEW_PASSWORD_MIN_LENGTH}
                  autoComplete="new-password"
                  value={confirm}
                  disabled={busy}
                  onChange={(e) => {
                    setConfirm(e.target.value);
                    setValidation(null);
                  }}
                  className="text-start"
                />
              </Field>
              {validation && (
                <p role="alert" className="text-sm text-destructive">
                  {tr(validation)}
                </p>
              )}
              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? tr("لحظات…") : tr("تعيين كلمة المرور")}
              </Button>
            </form>
          ) : (
            <p className="text-center text-sm leading-relaxed text-muted-foreground">
              {tr("هذا الرابط مخصص لاستعادة كلمة المرور. إذا وصلت هنا بالخطأ،")}{" "}
              <Link
                to="/auth"
                className="font-semibold text-primary hover:underline"
              >
                {tr("اطلب رابطاً جديداً")}
              </Link>
              .
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
