import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Eye, MailPlus, UserMinus } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/app/fields";
import { LoadingBlock, ErrorBlock } from "@/components/app/ui-bits";
import { useSession } from "@/lib/session";
import { inviteMember, listInvitations, revokeInvitation, setRolePreview, updateCompany } from "@/lib/warsha-api";
import { ACTION_LABELS, approximatelyOnline, changeTeamMember, readTeam, teamKey, type TeamMember } from "@/lib/team-activity";
import { ROLE_LABELS, type AppRole } from "@/lib/warsha-types";
import { formatDateTime } from "@/lib/format";
import { PRICE_LIST } from "@/lib/price-list";
const ROLES: AppRole[] = ["accountant", "factory", "warehouse"];
export function OwnerTeam({ company, user, role }: { company: string; user: string; role: string }) {
  const session = useSession(), client = useQueryClient();
  const key = teamKey(company, user, role), invitationsKey = [...key, "invitations"];
  const members = useQuery({ queryKey: key, queryFn: ({ signal }) => readTeam(company, signal), retry: false, refetchInterval: 45_000, refetchIntervalInBackground: false, refetchOnWindowFocus: "always" });
  const invitations = useQuery({ queryKey: invitationsKey, queryFn: () => listInvitations(company), retry: false, refetchOnWindowFocus: "always" });
  const [email, setEmail] = useState(""), [inviteRole, setInviteRole] = useState<AppRole>("accountant");
  const [companyName, setCompanyName] = useState(session.current?.company_name ?? "");
  const [target, setTarget] = useState<TeamMember | null>(null), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const mounted = useRef(true), pending = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function reload() {
    const results = await Promise.all([members.refetch(), invitations.refetch()]);
    return results.some(result => result.isError);
  }
  async function write(operation: () => Promise<unknown>, success: string, committed?: () => void) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setMessage("");
    let saved = false;
    try {
      await operation(); saved = true;
      if (!mounted.current) return;
      committed?.();
      await client.cancelQueries({ queryKey: key });
      if (!mounted.current) return;
      const failed = await reload();
      if (mounted.current) setMessage(failed ? `${success}؛ لكن تعذّر تحديث القائمة. أعد تحميلها دون تكرار العملية.` : success);
    } catch (error) {
      if (mounted.current) {
        if (!saved && error && typeof error === "object" && "code" in error && error.code === "CONFLICT") {
          setTarget(null);
          await reload();
          if (mounted.current) setMessage("تغير السجل؛ حدّثنا القائمة. اختر الموظف وأكد اسمه مجددًا، دون تكرار تلقائي للعملية.");
        } else setMessage(saved ? `${success}؛ تعذّر تحديث القائمة فقط.` : error instanceof Error ? error.message : "تعذّر إتمام الطلب");
      }
    } finally { pending.current = false; if (mounted.current) setBusy(false); }
  }
  function invite(event: FormEvent) { event.preventDefault(); void write(() => inviteMember(company, email.trim(), inviteRole), "سُجّلت الدعوة، ولم تُرسل رسالة تلقائية", () => setEmail("")); }
  async function copyLink() {
    try { await navigator.clipboard.writeText(`${window.location.origin}/auth`); if (mounted.current) setMessage("نُسخ رابط التسجيل؛ شاركه مع الموظف ليُنشئ حسابه ويؤكد بريده بنفسه"); }
    catch { if (mounted.current) setMessage(`تعذّر النسخ؛ رابط التسجيل: ${window.location.origin}/auth`); }
  }
  const error = members.error ?? invitations.error;
  return <AppShell title="الفريق والصلاحيات" description="الوصول للشركة فقط؛ إلغاء الموظف لا يمس حسابه أو سجل الأعمال.">
    <section className="mb-8 border-b border-border pb-6">
      <h2 className="mb-3 font-bold">اسم الشركة</h2>
      <form className="flex flex-wrap items-end gap-3" onSubmit={event => {
        event.preventDefault();
        void write(async () => {
          await updateCompany(company, companyName.trim());
          if (!mounted.current) return;
          try { await session.refreshCompanyName(); }
          catch { throw Object.assign(new Error("حُفظ اسم الشركة؛ تعذّر تحديث الاسم المعروض فقط. لا تكرر الحفظ."), { committed: true }); }
        }, "حُفظ اسم الشركة");
      }}>
        <Field label="اسم الشركة" htmlFor="company-name"><Input id="company-name" required value={companyName} disabled={busy} onChange={event => setCompanyName(event.target.value)} /></Field>
        <Button type="submit" disabled={busy || !companyName.trim()}>حفظ اسم الشركة</Button>
      </form>
    </section>
    <section className="mb-8 border-b border-border pb-6">
      <h2 className="mb-3 font-bold">دعوة موظف</h2>
      <p className="mb-4 text-sm text-muted-foreground">لا تُرسل رسالة دعوة تلقائيًا. شارك رابط التسجيل؛ الموظف ينشئ كلمة مروره ويؤكد بريده بنفسه. للاستبدال: ألغِ وصول الموظف القديم ثم ادعُ البديل بالدور المطلوب.</p>
      <form onSubmit={invite} className="grid items-end gap-3 sm:grid-cols-[1fr_170px_auto]">
        <Field label="بريد الموظف" htmlFor="team-email"><Input id="team-email" type="email" dir="ltr" required value={email} disabled={busy} onChange={e => setEmail(e.target.value)} /></Field>
        <Field label="دور الموظف"><Select value={inviteRole} disabled={busy} onValueChange={v => setInviteRole(v as AppRole)}><SelectTrigger aria-label="دور الدعوة"><SelectValue /></SelectTrigger><SelectContent>{ROLES.map(r => <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>)}</SelectContent></Select></Field>
        <Button type="submit" disabled={busy || members.isPending || members.isError || invitations.isError}><MailPlus className="size-4" />تسجيل الدعوة</Button>
      </form>
      <Button className="mt-3" variant="outline" onClick={() => void copyLink()} disabled={busy}><Copy className="size-4" />نسخ رابط التسجيل</Button>
    </section>
    {message && <p role="status" className="mb-4 text-sm">{message}</p>}
    {members.isPending || invitations.isPending ? <LoadingBlock /> : error ? <ErrorBlock message="تعذّر تحديث الفريق؛ لا نعرض قائمة قديمة باعتبارها مؤكدة." onRetry={() => void reload()} /> : <>
      <section>
        <h2 className="font-bold">الموظفون — النشطون وغير النشطين</h2>
        <p className="mt-2 text-sm text-muted-foreground">متصل مؤخرًا تقدير من نشاط الموقع الظاهر خلال دقيقتين، وليس سجل حضور أو قياسًا للانتباه. الأوقات بتوقيت القاهرة.</p>
        {!members.data?.members.length && <p className="py-5 text-muted-foreground">لا يوجد موظفون.</p>}
        <ul className="mt-4 divide-y divide-border">{members.data?.members.map(m => {
          const action = m.latest_action;
          const piece = action && ["piece_cost", "price_list"].includes(action.entity) ? PRICE_LIST[Number(action.entity_id) - 1]?.name : null;
          return <li key={m.id} className="flex flex-wrap items-start gap-4 py-5">
            <div className="min-w-0 flex-1 basis-60">
              <h3 className="break-all font-semibold" dir="ltr">{m.email}</h3>
              <p className="mt-1 text-sm">{m.active ? "نشط" : "غير نشط — الوصول ملغى"} · {ROLE_LABELS[m.role]}</p>
              <p className="mt-2 text-xs text-muted-foreground">{m.active && approximatelyOnline(m.last_seen_at, members.data?.observed_at ?? "") ? "متصل مؤخرًا (تقريبي)" : m.last_seen_at ? `آخر ظهور: ${formatDateTime(m.last_seen_at)}` : "لا يوجد ظهور مسجل"}</p>
              <p className="mt-2 text-sm">{action ? `آخر عمل: ${ACTION_LABELS[action.action] ?? "إجراء مسجل"}${piece || action.entity_name ? ` — ${piece ?? action.entity_name}` : ""}` : "لا يوجد عمل مسجل بعد"}</p>
              {action && <time className="text-xs text-muted-foreground" dateTime={action.created_at}>{formatDateTime(action.created_at)}</time>}
            </div>
            {m.protected_owner ? <span className="text-sm font-semibold text-primary">المالك — محمي</span> : m.active ? <div className="flex flex-wrap gap-2">
              <Select value={m.role} disabled={busy} onValueChange={r => void write(() => changeTeamMember(company, m, r as AppRole), "حُدّث دور الموظف")}><SelectTrigger className="w-36" aria-label={`دور ${m.email}`}><SelectValue /></SelectTrigger><SelectContent>{ROLES.map(r => <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>)}</SelectContent></Select>
              <Button variant="outline" disabled={busy} onClick={() => setTarget(m)}><UserMinus className="size-4" />إلغاء الوصول</Button>
            </div> : <Button variant="outline" disabled={busy} onClick={() => { setEmail(m.email); setInviteRole(m.role === "owner" ? "accountant" : m.role); setMessage("راجع الدور ثم سجّل دعوة جديدة مقصودة لهذا الموظف"); document.getElementById("team-email")?.focus(); }}>دعوة جديدة</Button>}
          </li>;
        })}</ul>
      </section>
      <section className="mt-8 border-t border-border pt-6"><h2 className="mb-3 font-bold">الدعوات المعلّقة</h2>{!invitations.data?.length ? <p className="text-sm text-muted-foreground">لا توجد دعوات معلّقة.</p> : <ul className="divide-y divide-border">{invitations.data.map(inv => <li key={inv.id} className="flex flex-wrap items-center gap-3 py-3"><span dir="ltr" className="min-w-0 flex-1 break-all">{inv.email}</span><span className="text-sm">{ROLE_LABELS[inv.role]} — بانتظار تأكيد الحساب</span><Button variant="outline" disabled={busy} onClick={() => void write(() => revokeInvitation(inv.id), "أُلغيت الدعوة")}>إلغاء الدعوة</Button></li>)}</ul>}</section>
    </>}
    {session.isRealOwner && <section className="mt-8 border-t border-border pt-6"><h2 className="mb-3 font-bold">تجربة الصلاحيات</h2><div className="flex flex-wrap gap-2">{ROLES.map(r => <Button key={r} variant="outline" disabled={busy} onClick={() => void write(() => setRolePreview(company, r), "حُفظت تجربة الصلاحيات", () => { void session.refresh(); })}><Eye className="size-4" />{ROLE_LABELS[r]}</Button>)}</div></section>}
    <Dialog open={!!target} onOpenChange={open => { if (!busy && !open) setTarget(null); }}><DialogContent><DialogHeader><DialogTitle>إلغاء وصول الموظف؟</DialogTitle><DialogDescription>سيُلغى وصول {target?.email} لهذه الشركة وتُلغى دعواته المعلّقة. يبقى حسابه وسجل أعماله محفوظين.</DialogDescription></DialogHeader>{message && <p role="status" className="text-sm">{message}</p>}<div className="flex flex-wrap gap-2"><Button variant="destructive" disabled={busy || !target} onClick={() => { if (target) { const captured = target; void write(() => changeTeamMember(company, captured, null), "أُلغي وصول الموظف", () => setTarget(null)); } }}>تأكيد إلغاء الوصول</Button><Button variant="outline" disabled={busy} onClick={() => setTarget(null)}>رجوع</Button></div></DialogContent></Dialog>
  </AppShell>;
}