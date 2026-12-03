import type { CustomerPanel } from "@/lib/customer-preview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { translate as tr } from "@/lib/language";
import type { Customer } from "@/lib/customer-preview";

function EntryField({
  label,
  value,
  change,
  type = "text",
  limit = 180,
}: {
  label: string;
  value: string;
  change: (value: string) => void;
  type?: string;
  limit?: number;
}) {
  return (
    <label className="grid gap-1 text-sm">
      {tr(label)}
      <Input
        dir={type === "tel" ? "ltr" : "auto"}
        type={type}
        maxLength={limit}
        value={value}
        onBlur={(e) => {
          if (type === "date" && value !== e.currentTarget.value)
            change(e.currentTarget.value);
        }}
        onChange={(e) => change(e.currentTarget.value)}
      />
    </label>
  );
}

export function CustomerRecords({
  panel,
  draft,
  change,
}: {
  panel: CustomerPanel;
  draft: Customer;
  change: (d: Customer) => void;
}) {
  const box = "grid min-w-0 gap-2 rounded-md border border-border p-3";
  if (panel === "contacts")
    return (
      <div className="space-y-3">
        {draft.contacts.map((c, i) => {
          const patch = (fields: Partial<typeof c>) =>
            change({
              ...draft,
              contacts: draft.contacts.map((item) =>
                item.id === c.id ? { ...item, ...fields } : item,
              ),
            });
          return (
            <fieldset className={box} key={c.id}>
              <legend>{tr("جهة اتصال {0}", i + 1)}</legend>
              <EntryField
                label="اسم جهة الاتصال"
                value={c.name}
                change={(name) => patch({ name })}
              />
              <EntryField
                label="وظيفة جهة الاتصال"
                value={c.role}
                change={(role) => patch({ role })}
              />
              <EntryField
                label="تليفون جهة الاتصال"
                type="tel"
                value={c.phone}
                change={(phone) => patch({ phone })}
              />
              <Button
                type="button"
                variant="ghost"
                onClick={() =>
                  change({
                    ...draft,
                    contacts: draft.contacts.filter((item) => item.id !== c.id),
                  })
                }
              >
                {tr("إزالة جهة الاتصال")}
              </Button>
            </fieldset>
          );
        })}
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            change({
              ...draft,
              contacts: [
                ...draft.contacts,
                { id: crypto.randomUUID(), name: "", role: "", phone: "" },
              ],
            })
          }
        >
          {tr("إضافة جهة اتصال")}
        </Button>
      </div>
    );
  if (panel === "followUps")
    return (
      <div className="space-y-3">
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            change({
              ...draft,
              followUps: [
                {
                  id: crypto.randomUUID(),
                  created: new Date().toISOString(),
                  note: "",
                  assignee: "",
                  due: "",
                  done: false,
                },
                ...draft.followUps,
              ],
            })
          }
        >
          {tr("إضافة متابعة")}
        </Button>
        {draft.followUps.map((f) => {
          const patch = (fields: Partial<typeof f>) =>
            change({
              ...draft,
              followUps: draft.followUps.map((item) =>
                item.id === f.id ? { ...item, ...fields } : item,
              ),
            });
          return (
            <fieldset className={box} key={f.id}>
              <legend>
                {tr("تاريخ التسجيل")} ·{" "}
                <bdi>
                  {new Date(f.created).toLocaleDateString(undefined, {
                    timeZone: "Africa/Cairo",
                  })}
                </bdi>
              </legend>
              <EntryField
                label="ملخص الاتفاق"
                limit={600}
                value={f.note}
                change={(note) => patch({ note })}
              />
              <EntryField
                label="مسؤول المتابعة"
                value={f.assignee}
                change={(assignee) => patch({ assignee })}
              />
              <EntryField
                label="موعد المتابعة"
                type="date"
                value={f.due}
                change={(due) => patch({ due })}
              />
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={f.done}
                  onChange={(e) => patch({ done: e.target.checked })}
                />
                {tr("تمت المتابعة")}
              </label>
            </fieldset>
          );
        })}
      </div>
    );
  if (panel === "sites")
    return (
      <div className="space-y-3">
        <EntryField
          label="عنوان الفواتير"
          limit={300}
          value={draft.billingAddress}
          change={(billingAddress) => change({ ...draft, billingAddress })}
        />
        {draft.sites.map((s, i) => {
          const patch = (fields: Partial<typeof s>) =>
            change({
              ...draft,
              sites: draft.sites.map((item) =>
                item.id === s.id ? { ...item, ...fields } : item,
              ),
            });
          return (
            <fieldset key={s.id} className={box}>
              <legend>{tr("موقع تسليم {0}", i + 1)}</legend>
              <EntryField
                label="اسم موقع التسليم"
                limit={100}
                value={s.name}
                change={(name) => patch({ name })}
              />
              <EntryField
                label="عنوان موقع التسليم"
                limit={300}
                value={s.address}
                change={(address) => patch({ address })}
              />
              <Button
                type="button"
                variant="ghost"
                onClick={() =>
                  change({
                    ...draft,
                    sites: draft.sites.filter((item) => item.id !== s.id),
                  })
                }
              >
                {tr("إزالة موقع التسليم")}
              </Button>
            </fieldset>
          );
        })}
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            change({
              ...draft,
              sites: [
                ...draft.sites,
                { id: crypto.randomUUID(), name: "", address: "" },
              ],
            })
          }
        >
          {tr("إضافة موقع تسليم")}
        </Button>
      </div>
    );
  return null;
}
