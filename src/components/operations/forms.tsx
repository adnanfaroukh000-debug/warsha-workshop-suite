import { useState, type FormEvent, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { translate as tr } from "@/lib/language";
import { useFinanceIdentity } from "@/lib/projects/identity";
import { changeOperations, type Operations } from "@/lib/workshop-operations";

const fieldStyle =
  "min-h-10 w-full rounded border border-input bg-background px-2";
export function Field({
  label,
  name,
  value = "",
  required = true,
  type = "text",
  choices,
}: {
  label: string;
  name: string;
  value?: string;
  required?: boolean;
  type?: string;
  choices?: [string, string][];
}) {
  return (
    <label className="grid gap-1 text-sm">
      {tr(label)}
      {choices ? (
        <select
          aria-label={tr(label)}
          className={fieldStyle}
          name={name}
          required={required}
          defaultValue={value}
        >
          <option value="">{tr("اختر")}</option>
          {choices.map(([id, text]) => (
            <option key={id} value={id}>
              {text}
            </option>
          ))}
        </select>
      ) : (
        <Input
          type={type}
          name={name}
          defaultValue={value}
          required={required}
          maxLength={160}
        />
      )}
    </label>
  );
}
export function OperationForm({
  company,
  title,
  children,
  write,
  after,
}: {
  company: string;
  title: string;
  children: ReactNode;
  write: (s: Operations, f: FormData) => void;
  after?: () => void;
}) {
  const { token, isCurrent } = useFinanceIdentity();
  const [message, setMessage] = useState("");
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!isCurrent(token)) {
      setMessage("تعذّر التحقق من الصلاحية.");
      return;
    }
    const form = e.currentTarget,
      data = new FormData(form);
    try {
      changeOperations(company, (s) => write(s, data));
      form.reset();
      setMessage("تم الحفظ.");
      after?.();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "تعذّر الحفظ.");
    }
  }
  return (
    <form
      aria-label={tr(title)}
      onSubmit={submit}
      className="grid gap-3 rounded-md border p-4 sm:grid-cols-2"
    >
      <h3 className="font-bold sm:col-span-2">{tr(title)}</h3>
      {children}
      <Button type="submit" className="self-end">
        {tr(title)}
      </Button>
      {message && (
        <p role="status" className="text-sm">
          {tr(message)}
        </p>
      )}
    </form>
  );
}
