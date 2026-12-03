import { shouldBlockLeave } from "@/lib/unsaved-changes";
import { useEffect, useRef } from "react";
import { useBlocker, useRouter } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useSession } from "@/lib/session";
import { translate as tr, useLanguage, currentLanguage } from "@/lib/language";

/** Accessible save / discard / continue prompt for unsaved financial drafts. */
export function UnsavedChangesDialog({
  open,
  onSave,
  canSave,
  onDiscard,
  onContinue,
  pending = false,
}: {
  open: boolean;
  onSave?: () => void;
  canSave?: boolean;
  onDiscard: () => void;
  onContinue: () => void;
  pending?: boolean;
}) {
  useLanguage();
  return (
    <AlertDialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onContinue();
      }}
    >
      <AlertDialogContent
        dir={currentLanguage() === "ar" ? "rtl" : "ltr"}
        className="max-w-[calc(100vw-2rem)] sm:max-w-md"
      >
        <AlertDialogTitle>{tr("لديك تعديلات غير محفوظة")}</AlertDialogTitle>
        <AlertDialogDescription>
          {pending
            ? tr(
                "لم تُحسم نتيجة الحفظ بعد؛ لا يمكن المغادرة أو التجاهل الآن. ارجع للنموذج لانتظار النتيجة أو لإعادة المحاولة بالطلب نفسه.",
              )
            : tr(
                "إذا تابعت دون حفظ ستُفقد التعديلات في هذه الخانات فقط. لا يُحفظ شيء تلقائيًا.",
              )}
        </AlertDialogDescription>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            variant="ghost"
            className="min-h-11"
            onClick={onContinue}
            autoFocus
          >
            {pending
              ? tr("الرجوع لحسم الحفظ / إعادة المحاولة")
              : tr("متابعة التحرير")}
          </Button>
          <Button
            variant="outline"
            className="min-h-11"
            disabled={pending}
            onClick={onDiscard}
          >
            {tr("تجاهل التعديلات")}
          </Button>
          {onSave && (
            <Button
              className="min-h-11"
              disabled={pending || !canSave}
              onClick={onSave}
            >
              {pending ? tr("جارٍ الحفظ…") : tr("حفظ")}
            </Button>
          )}
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * Blocks in-app navigation and tab closing while `dirty`, and while a write is `pending`
 * (voluntary proceed/discard stay disabled until the save outcome resolves; returning to the form is always allowed).
 * `allowSameRouteSearch`: search/filter changes on the same page are harmless and not blocked —
 * callers must then keep the dirty edit visible. Identity changes stay authoritative: the guard
 * never blocks once the session is no longer ready, and owners remount drafts per identity.
 * Renders nothing outside a router (unit tests).
 */
export type LeaveGuardProps = {
  dirty: boolean;
  pending?: boolean;
  allowSameRouteSearch?: boolean;
};
export function RouteLeaveGuard(props: LeaveGuardProps) {
  const router = useRouter({ warn: false });
  if (!router) return null;
  return <Blocker {...props} />;
}
function Blocker({
  dirty,
  pending = false,
  allowSameRouteSearch = false,
}: LeaveGuardProps) {
  const session = useSession();
  const state = useRef({
    ready: session.status === "ready",
    dirty,
    pending,
    allowSameRouteSearch,
  });
  useEffect(() => {
    state.current = {
      ready: session.status === "ready",
      dirty,
      pending,
      allowSameRouteSearch,
    };
  });
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      shouldBlockLeave(state.current, current.pathname, next.pathname),
    enableBeforeUnload: () =>
      state.current.ready && (state.current.dirty || state.current.pending),
    withResolver: true,
  });
  useEffect(() => {
    if (blocker.status !== "blocked") return;
    // Forced auth/tenant/role transitions clear immediately; a resolved save with nothing left to lose proceeds.
    if (session.status !== "ready" || (!pending && !dirty)) blocker.proceed?.();
  }, [blocker, session.status, pending, dirty]);
  return (
    <UnsavedChangesDialog
      open={blocker.status === "blocked" && session.status === "ready"}
      pending={pending}
      onDiscard={() => {
        if (!state.current.pending) blocker.proceed?.();
      }}
      onContinue={() => blocker.reset?.()}
    />
  );
}
