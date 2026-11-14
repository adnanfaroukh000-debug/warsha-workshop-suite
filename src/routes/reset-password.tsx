import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import { BrandMarkLight } from "@/components/app/brand";
import { Field } from "@/components/app/fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { externalSupabase } from "@/integrations/external/client";
import { pageHead } from "@/lib/seo";
import { verifyRecoverySession } from "@/lib/recovery";
import { safeError } from "@/lib/safe-errors";

export const Route = createFileRoute("/reset-password")({
  head: () => pageHead("تعيين كلمة مرور جديدة", "عيّن كلمة مرور جديدة لحسابك في ورشة."),
  component: ResetPassword,
});

function ResetPassword() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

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
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      toast.error("كلمتا المرور غير متطابقتين");
      return;
    }
    setBusy(true);
    try {
      const { error } = await externalSupabase.auth.updateUser({ password });
      if (error) throw safeError(error);
      toast.success("تم تعيين كلمة المرور الجديدة");
      await navigate({ to: "/overview", replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "تعذّر تعيين كلمة المرور");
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
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight">كلمة مرور جديدة</h1>
        </div>
        <div className="surface p-6 sm:p-8">
          {ready ? (
            <form onSubmit={submit} className="space-y-4">
              <Field label="كلمة المرور الجديدة" htmlFor="new-password" hint="٦ أحرف على الأقل">
                <Input
                  id="new-password"
                  type="password"
                  dir="ltr"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="text-left"
                />
              </Field>
              <Field label="تأكيد كلمة المرور" htmlFor="confirm-password">
                <Input
                  id="confirm-password"
                  type="password"
                  dir="ltr"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  className="text-left"
                />
              </Field>
              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? "لحظات…" : "تعيين كلمة المرور"}
              </Button>
            </form>
          ) : (
            <p className="text-center text-sm leading-relaxed text-muted-foreground">
              هذا الرابط مخصص لاستعادة كلمة المرور. إذا وصلت هنا بالخطأ،{" "}
              <Link to="/auth" className="font-semibold text-primary hover:underline">
                اطلب رابطاً جديداً
              </Link>
              .
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
