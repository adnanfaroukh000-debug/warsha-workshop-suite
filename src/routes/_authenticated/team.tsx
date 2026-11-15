import { useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Eye, FlaskConical, MailPlus, UserMinus, Users } from "lucide-react";
import { toast } from "sonner";

import { AppShell } from "@/components/app/app-shell";
import { Field } from "@/components/app/fields";
import { EmptyState, ErrorBlock, LoadingBlock, Panel } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDate } from "@/lib/format";
import { pageHead } from "@/lib/seo";
import { useCompany, useSession } from "@/lib/session";
import {
  inviteMember,
  listInvitations,
  listMembers,
  revokeInvitation,
  revokeMember,
  seedDemoData,
  setRolePreview,
  updateCompany,
  updateMemberRole,
} from "@/lib/warsha-api";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, type AppRole } from "@/lib/warsha-types";

export const Route = createFileRoute("/_authenticated/team")({
  head: () => pageHead("الفريق والصلاحيات", "دعوة الأعضاء وإدارة الأدوار وتجربة الصلاحيات."),
  component: TeamPage,
});

const INVITABLE_ROLES: AppRole[] = ["accountant", "warehouse", "factory"];

function InviteDialog({ companyId }: { companyId: string }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AppRole>("warehouse");
  const qc = useQueryClient();

  const mutation = useMutation({
    mutationFn: () => inviteMember(companyId, email, role),
    onSuccess: () => {
      toast.success("سُجّلت الدعوة", {
        description: "تُقبل الدعوة تلقائياً عندما يسجّل صاحب البريد دخوله بحساب مؤكد.",
      });
      setOpen(false);
      setEmail("");
      void qc.invalidateQueries({ queryKey: ["invitations", companyId] });
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <MailPlus className="h-4 w-4" aria-hidden="true" />
          دعوة عضو
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>دعوة عضو جديد</DialogTitle>
          <DialogDescription>
            تُربط الدعوة بالبريد الإلكتروني. عندما ينشئ صاحبها حساباً ويؤكد بريده ينضم تلقائياً بالدور المحدد.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            mutation.mutate();
          }}
        >
          <Field label="البريد الإلكتروني" htmlFor="inv-email">
            <Input
              id="inv-email"
              type="email"
              dir="ltr"
              required
              placeholder="member@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="text-left"
            />
          </Field>
          <Field label="الدور" hint={ROLE_DESCRIPTIONS[role]}>
            <Select value={role} onValueChange={(v) => setRole(v as AppRole)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INVITABLE_ROLES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Button type="submit" className="w-full" disabled={mutation.isPending}>
            {mutation.isPending ? "جارٍ الإرسال…" : "تسجيل الدعوة"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TeamPage() {
  const { effectiveRole, status } = useSession();
  if (status !== "ready" || effectiveRole !== "owner")
    return <AppShell title="الفريق والصلاحيات"><p role="alert">إدارة الفريق متاحة للمالك فقط.</p></AppShell>;
  return <OwnerTeamPage />;
}

function OwnerTeamPage() {
  const { companyId, isDemo, companyName } = useCompany();
  const { refresh, isRealOwner, current } = useSession();
  const qc = useQueryClient();
  const [newName, setNewName] = useState(companyName);

  const members = useQuery({ queryKey: ["members", companyId], queryFn: () => listMembers(companyId) });
  const invitations = useQuery({ queryKey: ["invitations", companyId], queryFn: () => listInvitations(companyId) });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["members", companyId] });
    void qc.invalidateQueries({ queryKey: ["invitations", companyId] });
  };

  const roleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: AppRole }) => updateMemberRole(companyId, userId, role),
    onSuccess: () => {
      toast.success("حُدّث الدور");
      invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  const revokeMutation = useMutation({
    mutationFn: (userId: string) => revokeMember(companyId, userId),
    onSuccess: () => {
      toast.success("أُلغيت العضوية");
      invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  const revokeInvMutation = useMutation({
    mutationFn: (id: string) => revokeInvitation(id),
    onSuccess: () => {
      toast.success("أُلغيت الدعوة");
      invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  const renameMutation = useMutation({
    mutationFn: () => updateCompany(companyId, newName),
    onSuccess: async () => {
      toast.success("حُدّث اسم الشركة");
      await refresh();
    },
    onError: (e) => toast.error(e.message),
  });

  const previewMutation = useMutation({
    mutationFn: (role: AppRole | null) => setRolePreview(companyId, role),
    onSuccess: async (_d, role) => {
      toast.success(role ? `ترى التطبيق الآن بدور «${ROLE_LABELS[role]}»` : "انتهت تجربة الصلاحيات");
      await refresh();
      qc.clear();
    },
    onError: (e) => toast.error(e.message),
  });

  const seedMutation = useMutation({
    mutationFn: () => seedDemoData(),
    onSuccess: async () => {
      toast.success("أُنشئت الشركة التجريبية ببياناتها", { description: "بدّل إليها من قائمة الشركة في القائمة الجانبية." });
      await refresh();
    },
    onError: (e) => toast.error(e.message),
  });

  if (members.isPending || invitations.isPending) {
    return (
      <AppShell title="الفريق والصلاحيات">
        <LoadingBlock />
      </AppShell>
    );
  }
  const err = members.error ?? invitations.error;
  if (err) {
    return (
      <AppShell title="الفريق والصلاحيات">
        <ErrorBlock message={err.message} onRetry={() => void members.refetch()} />
      </AppShell>
    );
  }

  const hasDemo = useSession().memberships.some((m) => m.is_demo);

  return (
    <AppShell
      title="الفريق والصلاحيات"
      description="الدعوات بالبريد الإلكتروني فقط، وكل تغيير في الأدوار يُسجَّل في التدقيق."
      actions={<InviteDialog companyId={companyId} />}
    >
      <div className="grid gap-6 lg:grid-cols-3">
        <Panel className="lg:col-span-2" title="الأعضاء" description="من يستطيع الدخول إلى هذه الشركة">
          {(members.data ?? []).length === 0 ? (
            <EmptyState icon={Users} title="لا يوجد أعضاء" description="ادعُ أول عضو ببريده الإلكتروني." />
          ) : (
            <ul className="divide-y divide-border">
              {(members.data ?? []).map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold" dir="ltr">
                      {m.email}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">انضم {formatDate(m.created_at)}</div>
                  </div>
                  {m.role === "owner" ? (
                    <span className="rounded-full bg-primary-soft px-3 py-1 text-xs font-semibold text-primary">
                      {ROLE_LABELS.owner}
                    </span>
                  ) : (
                    <>
                      <Select
                        value={m.role}
                        onValueChange={(v) => roleMutation.mutate({ userId: m.user_id, role: v as AppRole })}
                        disabled={roleMutation.isPending}
                      >
                        <SelectTrigger className="w-36">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {INVITABLE_ROLES.map((r) => (
                            <SelectItem key={r} value={r}>
                              {ROLE_LABELS[r]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        disabled={revokeMutation.isPending}
                        onClick={() => {
                          if (window.confirm(`إلغاء عضوية ${m.email}؟`)) revokeMutation.mutate(m.user_id);
                        }}
                      >
                        <UserMinus className="h-4 w-4" aria-hidden="true" />
                        إلغاء
                      </Button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <div className="space-y-6">
          <Panel title="دعوات معلّقة" description="بانتظار تسجيل أصحابها">
            {(invitations.data ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">لا توجد دعوات معلّقة.</p>
            ) : (
              <ul className="space-y-2">
                {(invitations.data ?? []).map((inv) => (
                  <li key={inv.id} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <div className="truncate font-medium" dir="ltr">
                        {inv.email}
                      </div>
                      <div className="text-[11px] text-muted-foreground">{ROLE_LABELS[inv.role]}</div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      disabled={revokeInvMutation.isPending}
                      onClick={() => revokeInvMutation.mutate(inv.id)}
                    >
                      إلغاء
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {isRealOwner && !isDemo && (
            <Panel title="تجربة الصلاحيات" description="للمالك فقط — تُطبَّق على الخادم أيضاً">
              <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
                شاهد التطبيق كما يراه كل دور. الصلاحيات تُفرض من قاعدة البيانات نفسها، فالتجربة حقيقية وليست إخفاءً
                شكلياً.
              </p>
              <div className="flex flex-wrap gap-2">
                {INVITABLE_ROLES.map((r) => (
                  <Button
                    key={r}
                    variant="outline"
                    size="sm"
                    disabled={previewMutation.isPending || current?.preview_role === r}
                    onClick={() => previewMutation.mutate(r)}
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    {ROLE_LABELS[r]}
                  </Button>
                ))}
              </div>
            </Panel>
          )}

          {isRealOwner && !isDemo && !hasDemo && (
            <Panel title="بيانات تجريبية" description="شركة منفصلة تماماً عن بياناتك">
              <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
                أنشئ نسخة تجريبية بخامات ومنتجات ومبيعات جاهزة للتدريب والعرض — لمرة واحدة، ولا تمس شركتك الفعلية.
              </p>
              <Button variant="outline" size="sm" disabled={seedMutation.isPending} onClick={() => seedMutation.mutate()}>
                <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                {seedMutation.isPending ? "جارٍ الإنشاء…" : "إنشاء الشركة التجريبية"}
              </Button>
            </Panel>
          )}

          {isRealOwner && (
            <Panel title="اسم الشركة" description="يظهر للفريق كله">
              <form
                className="flex gap-2"
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  renameMutation.mutate();
                }}
              >
                <Input
                  aria-label="اسم الشركة"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  minLength={2}
                  maxLength={120}
                  required
                />
                <Button type="submit" variant="outline" disabled={renameMutation.isPending}>
                  <Building2 className="h-4 w-4" aria-hidden="true" />
                  حفظ
                </Button>
              </form>
            </Panel>
          )}
        </div>
      </div>
    </AppShell>
  );
}
