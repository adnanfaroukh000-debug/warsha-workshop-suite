import { EmployeeTools } from "./employee-tools";
import { ListSearch } from "@/components/app/list-search";
import { matchesSearch } from "@/lib/projects/workspace";
import { InviteLink } from "./invite-link";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/app/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/app/fields";
import { readAdminTeam, teamKey } from "@/lib/team-activity";
import { inviteMember } from "@/lib/warsha-api";
import { ROLE_LABELS, type AppRole } from "@/lib/warsha-types";
import { translate as tr, useLanguage } from "@/lib/language";

const invitationRoles = [
  "auditor",
  "viewer",
  "warehouse",
  "factory",
] as const satisfies readonly AppRole[];
type InvitationRole = (typeof invitationRoles)[number];

export function AdminTeam({
  company,
  user,
}: {
  company: string;
  user: string;
}) {
  useLanguage();
  const roster = useQuery({
    queryKey: [...teamKey(company, user, "admin"), "roster"],
    queryFn: ({ signal }) => readAdminTeam(company, signal),
    retry: false,
  });
  const [email, setEmail] = useState("");
  const [query, setQuery] = useState("");
  const matches = roster.data?.filter((member) =>
    matchesSearch(query, member.email, tr(ROLE_LABELS[member.role])),
  );
  const [role, setRole] = useState<InvitationRole>("viewer");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  async function invite(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setMessage("");
    try {
      await inviteMember(company, email.trim(), role);
      setEmail("");
      setMessage(
        tr("سُجّلت الدعوة. شارك رابط التسجيل مع الموظف ليؤكد نفس البريد."),
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : tr("تعذّر إتمام الطلب"),
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <AppShell
      title={tr("الفريق")}
      description={tr("عرض الفريق وإصدار دعوات بالأدوار المتاحة للأدمن.")}
    >
      <EmployeeTools
        company={company}
        members={roster.isError ? [] : (roster.data ?? [])}
        owner={false}
      />
      <section className="mb-6 space-y-3 rounded-lg border border-border p-4">
        <h2 id="employee-invite" tabIndex={-1} className="font-bold">
          {tr("دعوة موظف")}
        </h2>
        <form
          className="grid items-end gap-3 sm:grid-cols-[1fr_150px_auto]"
          onSubmit={invite}
        >
          <Field label={tr("بريد الموظف")} htmlFor="admin-invite-email">
            <Input
              id="admin-invite-email"
              type="email"
              dir="ltr"
              value={email}
              required
              disabled={pending}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>
          <Field label={tr("دور الدعوة")} htmlFor="admin-invite-role">
            <select
              id="admin-invite-role"
              className="min-h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
              value={role}
              disabled={pending}
              onChange={(event) =>
                setRole(event.target.value as InvitationRole)
              }
            >
              {invitationRoles.map((value) => (
                <option key={value} value={value}>
                  {tr(ROLE_LABELS[value])}
                </option>
              ))}
            </select>
          </Field>
          <Button type="submit" disabled={pending}>
            {tr("تسجيل الدعوة")}
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">
          {tr("الدعوات الإدارية والمالية يحددها المالك. رابط التسجيل:")}
        </p>
        <a href="/auth" className="text-sm text-primary underline">
          {tr("صفحة التسجيل بالدعوة")}
        </a>
        <div>
          <InviteLink disabled={pending} onMessage={setMessage} />
        </div>
        {message && (
          <p role="status" className="text-sm">
            {tr(message)}
          </p>
        )}
      </section>
      <h2 id="employee-permissions" tabIndex={-1} className="mb-2 font-bold">
        {tr("صلاحيات الموظف")}
      </h2>
      <ListSearch
        label="بحث في أعضاء الفريق"
        value={query}
        onChange={setQuery}
      />
      {roster.isPending ? (
        <p role="status">{tr("جارٍ تحميل الفريق…")}</p>
      ) : roster.isError ? (
        <div className="space-y-3" role="alert">
          <p>{tr(roster.error.message)}</p>
          <Button variant="outline" onClick={() => void roster.refetch()}>
            {tr("إعادة المحاولة")}
          </Button>
        </div>
      ) : !matches?.length ? (
        <p>{tr(query ? "لا توجد نتائج مطابقة." : "لا يوجد موظفون.")}</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {matches.map((member) => (
            <li
              key={member.id}
              className="flex flex-wrap items-center justify-between gap-2 p-4"
            >
              <bdi className="break-all font-medium">{member.email}</bdi>
              <div className="flex flex-wrap gap-3 text-sm text-muted-foreground">
                <span>{tr(ROLE_LABELS[member.role])}</span>
                <span>{member.active ? tr("نشط") : tr("غير نشط")}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </AppShell>
  );
}
