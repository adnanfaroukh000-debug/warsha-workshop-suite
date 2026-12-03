import { useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Pencil, Plus, Search } from "lucide-react";
import { Field } from "@/components/app/fields";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Collections } from "@/components/operations/collections";
import { customerPanels, type CustomerPanel } from "@/lib/customer-preview";
import { CustomerRecords } from "./customer-records";
import {
  duplicateCustomers,
  duplicateKey,
  normalizedName,
  todayInCairo,
  listCustomers,
  newCustomer,
  saveCustomer,
  type Customer,
} from "@/lib/customer-preview";
import { translate as tr, useLanguage } from "@/lib/language";
import { projectsKey } from "@/lib/projects/api";
import { readProjectTree } from "@/lib/projects/browse";
import { useFinanceRead } from "@/lib/projects/identity";
import { draftStorage, searchText } from "@/lib/projects/workspace";
import { downloadBlob } from "@/lib/projects/report-sheets";

const fields = [
  ["name", "اسم العميل"],
  ["address", "العنوان"],
  ["phone", "رقم التليفون"],
  ["bank", "الحساب البنكي"],
] as const;

export default function CustomerDirectory({
  company,
  user,
}: {
  company: string;
  user: string;
}) {
  const language = useLanguage();
  const client = useQueryClient();
  const key = ["customer-directory", company, user];
  const directory = useQuery({
    queryKey: key,
    queryFn: () => listCustomers(company),
    retry: false,
  });
  const treeKey = projectsKey(company, "tree", "root");
  const tree = useQuery({
    queryKey: treeKey,
    queryFn: ({ signal }) => readProjectTree(company, null, signal),
    retry: false,
  });
  const projectRead = useFinanceRead(tree, treeKey, "projects");
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<Customer | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [panel, setPanel] = useState<CustomerPanel>("profile");
  const [todayOnly, setTodayOnly] = useState(false);
  const [reviewed, setReviewed] = useState("");
  function edit(customer: Customer, section: CustomerPanel = "profile") {
    setPanel(section);
    setReviewed("");
    setError("");
    setNotice("");
    setDraft(customer);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || saving) return;
    const invalid = !draft.name.trim()
      ? "profile"
      : draft.contacts.some((c) => !c.name.trim())
        ? "contacts"
        : draft.followUps.some(
              (f) => !f.note.trim() || !f.assignee.trim() || !f.due,
            )
          ? "followUps"
          : draft.sites.some((s) => !s.name.trim() || !s.address.trim())
            ? "sites"
            : null;
    if (invalid) {
      setPanel(invalid);
      setError(
        invalid === "profile"
          ? "أدخل اسم العميل."
          : invalid === "contacts"
            ? "أدخل اسم جهة الاتصال."
            : invalid === "sites"
              ? "أدخل اسم الموقع وعنوانه."
              : "أكمل الاتفاق والمسؤول وموعد المتابعة.",
      );
      return;
    }
    if (duplicates.length && reviewed !== signature) {
      setPanel("profile");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const saved = await saveCustomer(
        company,
        draft,
        duplicateKey(duplicates),
      );
      await client.cancelQueries({ queryKey: key, exact: true });
      client.setQueryData<Customer[]>(key, (previous) => [
        ...(previous ?? []).filter((row) => row.id !== saved.id),
        saved,
      ]);
      void client.invalidateQueries({ queryKey: key, exact: true });
      void client.invalidateQueries({
        queryKey: ["project-customer-names", company],
      });
      setDraft(null);
      setSearch("");
      setNotice("تم حفظ بيانات العميل.");
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "";
      setError(message || "تعذّر حفظ بيانات العميل في المتصفح.");
      void directory.refetch();
    } finally {
      setSaving(false);
    }
  }

  const duplicates =
    draft && !draft.revision
      ? duplicateCustomers(draft, directory.data ?? [])
      : [];
  const signature = JSON.stringify([
    draft?.name,
    draft?.phone,
    duplicateKey(duplicates),
  ]);
  const today = todayInCairo();
  const needle = normalizedName(search);
  const rows = (directory.data ?? [])
    .filter(
      (row) =>
        (!todayOnly || row.followUps.some((f) => !f.done && f.due === today)) &&
        [
          row.name,
          row.phone,
          ...row.contacts.flatMap((c) => [c.name, c.phone]),
          row.id === "jotun" && row.name === "جوتن" ? "Jotun" : "",
        ].some((value) => normalizedName(value).includes(needle)),
    )
    .sort((a, b) => a.name.localeCompare(b.name, language));

  const summaries = useMemo(() => {
    const byName = new Map<string, string | null>();
    for (const c of directory.data ?? []) {
      const name = searchText(c.name);
      byName.set(name, byName.has(name) ? null : c.id);
    }
    type NextDelivery = { id: string; name: string; due: string };
    const result = new Map<
      string,
      { open: number; drafts: number; next?: NextDelivery }
    >();
    function bucket(p: { customerId?: string; customerName?: string }) {
      const id = p.customerId || byName.get(searchText(p.customerName));
      if (!id) return;
      if (!result.has(id)) result.set(id, { open: 0, drafts: 0 });
      return result.get(id);
    }
    if (projectRead.data) {
      for (const p of projectRead.data) {
        const b = bucket(p);
        if (!b || p.stage === "تم التسليم") continue;
        b.open++;
        if (
          p.due &&
          p.due >= today &&
          (!b.next ||
            p.due < b.next.due ||
            (p.due === b.next.due && p.name.localeCompare(b.next.name) < 0))
        ) {
          b.next = { id: p.id, name: p.name, due: p.due };
        }
      }
      for (const d of draftStorage(company, user).list()) {
        const b = bucket(d.initial);
        if (b) b.drafts++;
      }
    }
    return result;
  }, [company, user, today, projectRead.data, directory.data]);
  function projectSummary(row: Customer) {
    if (!projectRead.data || tree.isError)
      return (
        <p className="text-sm">
          {tr(
            tree.isPending
              ? "جارٍ تحميل المشاريع…"
              : "تعذّر تحميل ملخص المشاريع.",
          )}{" "}
          {tree.isError && (
            <Button variant="ghost" onClick={() => void tree.refetch()}>
              {tr("إعادة المحاولة")}
            </Button>
          )}
        </p>
      );
    const summary = summaries.get(row.id);
    const next = summary?.next;
    return (
      <div className="rounded-md bg-muted/50 p-3 text-sm">
        <p>
          {tr("مشاريع مفتوحة")} · {summary?.open ?? 0} · {tr("المسودات")} ·{" "}
          {summary?.drafts ?? 0}
        </p>
        <p>
          {tr("أقرب تسليم قادم")} ·{" "}
          {next ? (
            <Link
              className="underline"
              to="/projects"
              search={{ project: next.id }}
            >
              {next.name} · <bdi>{next.due}</bdi>
            </Link>
          ) : (
            tr("لا يوجد موعد قادم")
          )}
        </p>
      </div>
    );
  }
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <Field label="بحث بالاسم أو رقم التليفون" htmlFor="customer-search">
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id="customer-search"
                type="search"
                className="ps-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </Field>
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={todayOnly}
            onChange={(e) => setTodayOnly(e.target.checked)}
          />
          {tr("متابعات اليوم")}
        </label>
        <Button
          disabled={!directory.isSuccess}
          onClick={() => edit(newCustomer())}
        >
          <Plus />
          {tr("إضافة عميل")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {tr("معاينة محلية ببيانات تجريبية. تُحفظ السجلات في هذا المتصفح.")}
      </p>
      {notice && (
        <p role="status" className="text-sm">
          {tr(notice)}
        </p>
      )}
      {directory.isPending ? (
        <p role="status">{tr("جارٍ التحميل…")}</p>
      ) : directory.isError ? (
        <div role="alert">
          {tr("تعذّر قراءة السجل.")}{" "}
          <Button variant="outline" onClick={() => void directory.refetch()}>
            {tr("إعادة المحاولة")}
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <p role="status">{tr("لا يوجد عميل يطابق البحث.")}</p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {rows.map((row) => (
            <li
              key={row.id}
              className="min-w-0 rounded-lg border border-border bg-card p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <h2
                  dir="auto"
                  className="min-w-0 break-words text-lg font-bold"
                >
                  {row.id === "jotun" && row.name === "جوتن"
                    ? tr("جوتن")
                    : row.name}
                </h2>
                <Button asChild size="sm" variant="outline">
                  <Link
                    to="/projects"
                    search={{ customer: row.name, customerId: row.id }}
                  >
                    {tr("مشاريع العميل")}
                  </Link>
                </Button>
                <Button size="sm" variant="outline" onClick={() => edit(row)}>
                  <Pencil />
                  {tr("تعديل بيانات العميل")}
                </Button>
              </div>
              <dl className="mt-3 grid gap-2 text-sm">
                {fields.slice(1).map(([field, label]) => (
                  <div
                    className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2"
                    key={field}
                  >
                    <dt className="text-muted-foreground">{tr(label)}</dt>
                    <dd className="break-words">
                      <bdi>{row[field] || tr("غير مسجل")}</bdi>
                    </dd>
                  </div>
                ))}
                <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-baseline gap-2">
                  <dt className="text-muted-foreground">{tr("ملف العميل")}</dt>
                  <dd>
                    {row.file ? (
                      <button
                        type="button"
                        className="inline-flex max-w-full items-center gap-2 text-primary underline"
                        onClick={() => {
                          if (row.file) downloadBlob(row.file, row.file.name);
                        }}
                      >
                        <Download
                          aria-hidden="true"
                          className="size-4 shrink-0"
                        />
                        <bdi className="break-all">{row.file.name}</bdi>
                      </button>
                    ) : (
                      tr("غير مسجل")
                    )}
                  </dd>
                </div>
              </dl>
              <div className="mt-3 space-y-3 border-t pt-3">
                {projectSummary(row)}
                <Collections
                  company={company}
                  actor={user}
                  customer={row.id}
                  name={row.name}
                />
                {row.contacts.length > 0 && (
                  <ul className="space-y-1 text-sm">
                    {row.contacts.map((c) => (
                      <li key={c.id}>
                        <strong>{c.name}</strong> · {c.role}{" "}
                        <bdi>{c.phone}</bdi>
                      </li>
                    ))}
                  </ul>
                )}
                {row.followUps[0] && (
                  <div className="text-sm">
                    <strong>{tr("آخر اتفاق")}</strong> · {row.followUps[0].note}
                    <br />
                    {row.followUps[0].assignee} ·{" "}
                    <bdi>{row.followUps[0].due}</bdi> ·{" "}
                    {tr(
                      row.followUps[0].done ? "تمت المتابعة" : "متابعة مفتوحة",
                    )}
                  </div>
                )}
                {todayOnly &&
                  row.followUps
                    .filter(
                      (f) =>
                        !f.done &&
                        f.due === today &&
                        f.id !== row.followUps[0]?.id,
                    )
                    .map((f) => (
                      <p key={f.id} className="text-sm">
                        {tr("متابعات اليوم")} · {f.assignee} · {f.note}
                      </p>
                    ))}
                {row.billingAddress && (
                  <p className="text-sm">
                    {tr("عنوان الفواتير")} · {row.billingAddress}
                  </p>
                )}
                {row.sites.length > 0 && (
                  <ul className="text-sm">
                    {row.sites.map((s) => (
                      <li key={s.id}>
                        {s.name} · {s.address}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-wrap gap-2">
                  {(["contacts", "followUps", "sites"] as const).map((p) => (
                    <Button
                      key={p}
                      variant="outline"
                      size="sm"
                      onClick={() => edit(row, p)}
                    >
                      {tr(customerPanels[p])}
                    </Button>
                  ))}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={draft !== null}
        onOpenChange={(open) => {
          if (!open && !saving) setDraft(null);
        }}
      >
        {draft && (
          <DialogContent
            aria-describedby={undefined}
            className="max-h-[90dvh] overflow-y-auto"
          >
            <DialogHeader>
              <DialogTitle>
                {tr(draft.revision ? "تعديل بيانات العميل" : "إضافة عميل")}
              </DialogTitle>
            </DialogHeader>
            <form className="space-y-4" onSubmit={save}>
              <fieldset disabled={saving} className="min-w-0 space-y-3">
                <div className="flex flex-wrap gap-1">
                  {(Object.keys(customerPanels) as CustomerPanel[]).map((p) => (
                    <Button
                      type="button"
                      key={p}
                      size="sm"
                      aria-pressed={p === panel}
                      variant={p === panel ? "default" : "outline"}
                      onClick={() => setPanel(p)}
                    >
                      {tr(customerPanels[p])}
                    </Button>
                  ))}
                </div>
                {panel === "profile" && (
                  <>
                    {fields.map(([field, label]) => (
                      <Field
                        key={field}
                        label={label}
                        htmlFor={"customer-" + field}
                      >
                        <Input
                          id={"customer-" + field}
                          type={field === "phone" ? "tel" : "text"}
                          dir={field === "phone" ? "ltr" : "auto"}
                          required={field === "name"}
                          disabled={saving}
                          value={draft[field]}
                          onChange={(e) =>
                            setDraft({ ...draft, [field]: e.target.value })
                          }
                        />
                      </Field>
                    ))}
                    <Field label="رفع ملف" htmlFor="customer-file">
                      <Input
                        id="customer-file"
                        type="file"
                        disabled={saving}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) setDraft({ ...draft, file });
                        }}
                      />
                    </Field>
                    {draft.file && (
                      <p className="break-all text-sm">
                        {tr("ملف العميل")} · <bdi>{draft.file.name}</bdi>
                      </p>
                    )}
                  </>
                )}
                <CustomerRecords
                  panel={panel}
                  draft={draft}
                  change={setDraft}
                />
                {duplicates.length > 0 && (
                  <aside
                    className="space-y-2 rounded border p-3"
                    aria-label={tr("عملاء متشابهون")}
                  >
                    <strong>
                      {tr("يوجد عميل باسم مشابه أو بنفس التليفون")}
                    </strong>
                    <ul>
                      {duplicates.map((c) => (
                        <li key={c.id}>
                          {c.name} · <bdi>{c.phone}</bdi> · {c.address}
                        </li>
                      ))}
                    </ul>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={reviewed === signature}
                        onChange={(e) =>
                          setReviewed(e.target.checked ? signature : "")
                        }
                      />
                      {tr("راجعت البيانات وأريد إضافة سجل مستقل")}
                    </label>
                  </aside>
                )}
              </fieldset>
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {tr(error)}
                </p>
              )}
              <div className="flex gap-2">
                <Button
                  type="submit"
                  disabled={
                    saving ||
                    !draft.name.trim() ||
                    (!!duplicates.length && reviewed !== signature)
                  }
                >
                  {tr(saving ? "جارٍ الحفظ…" : "حفظ")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => setDraft(null)}
                >
                  {tr("إلغاء")}
                </Button>
              </div>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}
