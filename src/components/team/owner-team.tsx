import { EmployeeTools } from "./employee-tools";
import { ListSearch } from "@/components/app/list-search";
import { matchesSearch } from "@/lib/projects/workspace";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, MailPlus, UserMinus } from "lucide-react";
import { InviteLink } from "./invite-link";
import { AppShell } from "@/components/app/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Field } from "@/components/app/fields";
import { LoadingBlock, ErrorBlock } from "@/components/app/ui-bits";
import { useSession } from "@/lib/session";
import {
  inviteMember,
  listInvitations,
  revokeInvitation,
  setRolePreview,
} from "@/lib/warsha-api";
import {
  ACTION_LABELS,
  approximatelyOnline,
  changeTeamMember,
  readTeam,
  teamKey,
  type TeamMember,
} from "@/lib/team-activity";
import { ROLE_LABELS, type AppRole } from "@/lib/warsha-types";
import { formatDateTime } from "@/lib/format";
import { PRICE_LIST } from "@/lib/price-list";
import { translate as tr, useLanguage } from "@/lib/language";

const ROLES: AppRole[] = [
  "admin",
  "manager",
  "accountant",
  "auditor",
  "viewer",
  "factory",
  "warehouse",
];
export function OwnerTeam({
  company,
  user,
  role,
}: {
  company: string;
  user: string;
  role: string;
}) {
  useLanguage();
  const [query, setQuery] = useState("");
  const session = useSession(),
    client = useQueryClient();
  const key = teamKey(company, user, role),
    invitationsKey = [...key, "invitations"];
  const members = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => readTeam(company, signal),
    retry: false,
    refetchInterval: 45_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
  });
  const invitations = useQuery({
    queryKey: invitationsKey,
    queryFn: () => listInvitations(company),
    retry: false,
    refetchOnWindowFocus: "always",
  });
  const [email, setEmail] = useState(""),
    [inviteRole, setInviteRole] = useState<AppRole>("accountant");
  const shownMembers = members.data?.members.filter((m) =>
    matchesSearch(query, m.email, tr(ROLE_LABELS[m.role])),
  );
  const shownInvites = invitations.data?.filter((i) =>
    matchesSearch(query, i.email, tr(ROLE_LABELS[i.role])),
  );
  const [target, setTarget] = useState<TeamMember | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const mounted = useRef(true),
    pending = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function reload() {
    const results = await Promise.all([
      members.refetch(),
      invitations.refetch(),
    ]);
    return results.some((result) => result.isError);
  }
  async function write(
    operation: () => Promise<unknown>,
    success: string,
    committed?: () => void,
  ) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setMessage("");
    let saved = false;
    try {
      await operation();
      saved = true;
      if (!mounted.current) return;
      committed?.();
      await client.cancelQueries({ queryKey: key });
      if (!mounted.current) return;
      const failed = await reload();
      if (mounted.current)
        setMessage(
          failed
            ? tr(
                "{0}؛ لكن تعذّر تحديث القائمة. أعد تحميلها دون تكرار العملية.",
                tr(success),
              )
            : success,
        );
    } catch (error) {
      if (mounted.current) {
        if (
          !saved &&
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "CONFLICT"
        ) {
          setTarget(null);
          await reload();
          if (mounted.current)
            setMessage(
              tr(
                "تغير السجل؛ حدّثنا القائمة. اختر الموظف وأكد اسمه مجددًا، دون تكرار تلقائي للعملية.",
              ),
            );
        } else
          setMessage(
            saved
              ? tr("{0}؛ تعذّر تحديث القائمة فقط.", tr(success))
              : error instanceof Error
                ? error.message
                : tr("تعذّر إتمام الطلب"),
          );
      }
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function invite(event: FormEvent) {
    event.preventDefault();
    void write(
      () => inviteMember(company, email.trim(), inviteRole),
      tr("سُجّلت الدعوة، ولم تُرسل رسالة تلقائية"),
      () => setEmail(""),
    );
  }
  const error = members.error ?? invitations.error;
  return (
    <AppShell
      title={tr("الفريق")}
      description={tr(
        "الوصول للشركة فقط؛ إلغاء الموظف لا يمس حسابه أو سجل الأعمال.",
      )}
    >
      <EmployeeTools
        company={company}
        members={members.isError ? [] : (members.data?.members ?? [])}
        owner
      />
      <section className="mb-8 border-b border-border pb-6">
        <h2 id="employee-invite" tabIndex={-1} className="mb-3 font-bold">
          {tr("دعوة موظف")}
        </h2>
        <p className="mb-4 text-sm text-muted-foreground">
          {tr(
            "لا تُرسل رسالة دعوة تلقائيًا. شارك رابط التسجيل؛ الموظف ينشئ كلمة مروره ويؤكد بريده بنفسه. للاستبدال: ألغِ وصول الموظف القديم ثم ادعُ البديل بالدور المطلوب.",
          )}
        </p>
        <form
          onSubmit={invite}
          className="grid items-end gap-3 sm:grid-cols-[1fr_170px_auto]"
        >
          <Field label={tr("بريد الموظف")} htmlFor="team-email">
            <Input
              id="team-email"
              type="email"
              dir="ltr"
              required
              value={email}
              disabled={busy}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label={tr("دور الموظف")}>
            <Select
              value={inviteRole}
              disabled={busy}
              onValueChange={(v) => setInviteRole(v as AppRole)}
            >
              <SelectTrigger aria-label={tr("دور الدعوة")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROLES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {tr(ROLE_LABELS[r])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Button
            type="submit"
            disabled={
              busy ||
              members.isPending ||
              members.isError ||
              invitations.isError
            }
          >
            <MailPlus className="size-4" />
            {tr("تسجيل الدعوة")}
          </Button>
        </form>
        <InviteLink disabled={busy} onMessage={setMessage} />
      </section>
      {message && (
        <p role="status" className="mb-4 text-sm">
          {tr(message)}
        </p>
      )}
      {members.isPending || invitations.isPending ? (
        <LoadingBlock />
      ) : error ? (
        <ErrorBlock
          message={tr(
            "تعذّر تحديث الفريق؛ لا نعرض قائمة قديمة باعتبارها مؤكدة.",
          )}
          onRetry={() => void reload()}
        />
      ) : (
        <>
          <section>
            <h2 id="employee-permissions" tabIndex={-1} className="font-bold">
              {tr("الموظفون — النشطون وغير النشطين")}
            </h2>
            <ListSearch
              label="بحث في الفريق والدعوات"
              value={query}
              onChange={setQuery}
            />
            <p className="mt-2 text-sm text-muted-foreground">
              {tr(
                "متصل مؤخرًا تقدير من نشاط الموقع الظاهر خلال دقيقتين، وليس سجل حضور أو قياسًا للانتباه. الأوقات بتوقيت القاهرة.",
              )}
            </p>
            {!shownMembers?.length && (
              <p className="py-5 text-muted-foreground">
                {tr(query ? "لا توجد نتائج مطابقة." : "لا يوجد موظفون.")}
              </p>
            )}
            <ul className="mt-4 divide-y divide-border">
              {shownMembers?.map((m) => {
                const action = m.latest_action;
                const piece =
                  action && ["piece_cost", "price_list"].includes(action.entity)
                    ? PRICE_LIST[Number(action.entity_id) - 1]?.name
                    : null;
                return (
                  <li
                    key={m.id}
                    className="flex flex-wrap items-start gap-4 py-5"
                  >
                    <div className="min-w-0 flex-1 basis-60">
                      <h3 className="break-all font-semibold" dir="ltr">
                        {m.email}
                      </h3>
                      <p className="mt-1 text-sm">
                        {m.active ? tr("نشط") : tr("غير نشط — الوصول ملغى")} ·{" "}
                        {tr(ROLE_LABELS[m.role])}
                      </p>
                      <p className="mt-2 text-xs text-muted-foreground">
                        {m.active &&
                        approximatelyOnline(
                          m.last_seen_at,
                          members.data?.observed_at ?? "",
                        )
                          ? tr("متصل مؤخرًا (تقريبي)")
                          : m.last_seen_at
                            ? tr(
                                "آخر ظهور: {0}",
                                tr(formatDateTime(m.last_seen_at)),
                              )
                            : tr("لا يوجد ظهور مسجل")}
                      </p>
                      <p className="mt-2 text-sm">
                        {action
                          ? tr(
                              "آخر عمل: {0}{1}",
                              tr(ACTION_LABELS[action.action] ?? "إجراء مسجل"),
                              tr(
                                piece || action.entity_name
                                  ? ` — ${piece ?? action.entity_name}`
                                  : "",
                              ),
                            )
                          : tr("لا يوجد عمل مسجل بعد")}
                      </p>
                      {action && (
                        <time
                          className="text-xs text-muted-foreground"
                          dateTime={action.created_at}
                        >
                          {formatDateTime(action.created_at)}
                        </time>
                      )}
                    </div>
                    {m.protected_owner ? (
                      <span className="text-sm font-semibold text-primary">
                        {tr("المالك — محمي")}
                      </span>
                    ) : m.active ? (
                      <div className="flex flex-wrap gap-2">
                        <Select
                          value={m.role}
                          disabled={busy}
                          onValueChange={(r) =>
                            void write(
                              () => changeTeamMember(company, m, r as AppRole),
                              tr(
                                "سُجّلت دعوة بالدور الجديد. يُفعَّل الدور عند تسجيل دخول الموظف من جديد.",
                              ),
                            )
                          }
                        >
                          <SelectTrigger
                            className="w-36"
                            aria-label={tr("دعوة بدور جديد لـ {0}", m.email)}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {ROLES.map((r) => (
                              <SelectItem key={r} value={r}>
                                {tr(ROLE_LABELS[r])}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          variant="outline"
                          disabled={busy}
                          onClick={() => setTarget(m)}
                        >
                          <UserMinus className="size-4" />
                          {tr("إلغاء الوصول")}
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          setEmail(m.email);
                          setInviteRole(
                            m.role === "owner" ? "accountant" : m.role,
                          );
                          setMessage(
                            tr(
                              "راجع الدور ثم سجّل دعوة جديدة مقصودة لهذا الموظف",
                            ),
                          );
                          document.getElementById("team-email")?.focus();
                        }}
                      >
                        {tr("دعوة جديدة")}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
          <section className="mt-8 border-t border-border pt-6">
            <h2 className="mb-3 font-bold">{tr("الدعوات المعلّقة")}</h2>
            {!shownInvites?.length ? (
              <p className="text-sm text-muted-foreground">
                {tr(query ? "لا توجد نتائج مطابقة." : "لا توجد دعوات معلّقة.")}
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {shownInvites.map((inv) => (
                  <li
                    key={inv.id}
                    className="flex flex-wrap items-center gap-3 py-3"
                  >
                    <span dir="ltr" className="min-w-0 flex-1 break-all">
                      {inv.email}
                    </span>
                    <span className="text-sm">
                      {tr(ROLE_LABELS[inv.role])}
                      {inv.role_change_user_id
                        ? tr(" — بانتظار تسجيل الدخول لتفعيل الدور")
                        : tr(" — بانتظار تأكيد الحساب")}
                    </span>
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void write(
                          () => revokeInvitation(inv.id),
                          tr("أُلغيت الدعوة"),
                        )
                      }
                    >
                      {tr("إلغاء الدعوة")}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
      {session.isRealOwner && (
        <section className="mt-8 border-t border-border pt-6">
          <h2 className="mb-3 font-bold">{tr("تجربة الصلاحيات")}</h2>
          <div className="flex flex-wrap gap-2">
            {ROLES.map((r) => (
              <Button
                key={r}
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void write(
                    () => setRolePreview(company, r),
                    tr("حُفظت تجربة الصلاحيات"),
                    () => {
                      void session.refresh();
                    },
                  )
                }
              >
                <Eye className="size-4" />
                {tr(ROLE_LABELS[r])}
              </Button>
            ))}
          </div>
        </section>
      )}
      <Dialog
        open={!!target}
        onOpenChange={(open) => {
          if (!busy && !open) setTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tr("إلغاء وصول الموظف؟")}</DialogTitle>
            <DialogDescription>
              {tr("سيُلغى وصول ")}
              {target?.email}
              {tr(
                " لهذه الشركة وتُلغى دعواته المعلّقة. يبقى حسابه وسجل أعماله محفوظين.",
              )}
            </DialogDescription>
          </DialogHeader>
          {message && (
            <p role="status" className="text-sm">
              {tr(message)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="destructive"
              disabled={busy || !target}
              onClick={() => {
                if (target) {
                  const captured = target;
                  void write(
                    () => changeTeamMember(company, captured, null),
                    tr("أُلغي وصول الموظف"),
                    () => setTarget(null),
                  );
                }
              }}
            >
              {tr("تأكيد إلغاء الوصول")}
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setTarget(null)}
            >
              {tr("رجوع")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
