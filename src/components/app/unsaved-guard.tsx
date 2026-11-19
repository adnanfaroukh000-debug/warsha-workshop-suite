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
  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!o && !pending) onContinue(); }}>
      <AlertDialogContent dir="rtl" className="max-w-[calc(100vw-2rem)] sm:max-w-md">
        <AlertDialogTitle>لديك تعديلات غير محفوظة</AlertDialogTitle>
        <AlertDialogDescription>
          إذا تابعت دون حفظ ستُفقد التعديلات في هذه الخانات فقط. لا يُحفظ شيء تلقائيًا.
        </AlertDialogDescription>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" className="min-h-11" disabled={pending} onClick={onContinue} autoFocus>
            متابعة التحرير
          </Button>
          <Button variant="outline" className="min-h-11" disabled={pending} onClick={onDiscard}>
            تجاهل التعديلات
          </Button>
          {onSave && (
            <Button className="min-h-11" disabled={pending || !canSave} onClick={onSave}>
              {pending ? "جارٍ الحفظ…" : "حفظ"}
            </Button>
          )}
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * Blocks in-app navigation and tab closing while `dirty`. Identity changes stay authoritative:
 * the guard never blocks once the session is no longer ready, and owners remount drafts per identity.
 * Renders nothing outside a router (unit tests).
 */
export function RouteLeaveGuard({ dirty }: { dirty: boolean }) {
  const router = useRouter({ warn: false });
  if (!router) return null;
  return <Blocker dirty={dirty} />;
}
function Blocker({ dirty }: { dirty: boolean }) {
  const session = useSession();
  const ready = useRef(session.status === "ready");
  const dirtyRef = useRef(dirty);
  useEffect(() => {
    ready.current = session.status === "ready";
    dirtyRef.current = dirty;
  });
  const blocker = useBlocker({
    shouldBlockFn: () => dirtyRef.current && ready.current,
    enableBeforeUnload: () => dirtyRef.current && ready.current,
    withResolver: true,
  });
  useEffect(() => {
    if (blocker.status === "blocked" && session.status !== "ready") blocker.proceed?.();
  }, [blocker, session.status]);
  return (
    <UnsavedChangesDialog
      open={blocker.status === "blocked"}
      onDiscard={() => blocker.proceed?.()}
      onContinue={() => blocker.reset?.()}
    />
  );
}
