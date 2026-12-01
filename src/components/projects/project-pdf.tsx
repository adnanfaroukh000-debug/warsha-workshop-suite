import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { translate as tr, useLanguage } from "@/lib/language";
import {
  parseQuantity,
  type PdfCandidate,
  type ProjectDraft,
} from "@/lib/projects/model";

function lineCandidates(pages: string[]) {
  const rows: PdfCandidate[] = [];
  for (const [index, page] of pages.entries()) {
    for (const raw of page.split(/\r?\n/)) {
      const text = raw.trim();
      const match =
        /^(.+?)\s*(?:[×x*]|الكمية\s*[:：]?|qty\s*[:：]?)\s*([\d٠-٩۰-۹]+)$/i.exec(
          text,
        ) ?? /^([\d٠-٩۰-۹]+)\s+([^\d:：]+)$/.exec(text);
      if (!match) continue;
      const quantity =
        parseQuantity(match[2] ?? "") ?? parseQuantity(match[1] ?? "");
      if (quantity && rows.length < 200)
        rows.push({
          page: index + 1,
          text: text.slice(0, 240),
          quantity: String(quantity),
        });
    }
  }
  return rows;
}

function proposals(text: string) {
  const fields: Partial<
    Pick<ProjectDraft, "name" | "customerName" | "projectType">
  > = {};
  const labels = [
    [
      "name",
      /^(?:اسم المشروع|المشروع|project name|project)\s*[:：–-]\s*(.+)$/i,
    ],
    [
      "customerName",
      /^(?:اسم العميل|العميل|customer(?: name)?|client(?: name)?)\s*[:：–-]\s*(.+)$/i,
    ],
    ["projectType", /^(?:نوع المشروع|project type)\s*[:：–-]\s*(.+)$/i],
  ] as const;
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  for (const [key, pattern] of labels) {
    const matches = new Set(
      lines.map((line) => pattern.exec(line)?.[1]?.trim()).filter(Boolean),
    );
    const value = [...matches][0];
    if (matches.size === 1 && value && value.length <= 120) fields[key] = value;
  }
  return fields;
}

export function ProjectPdf({
  onApply,
  savedName,
}: {
  onApply: (values: Partial<ProjectDraft>, file: File) => void;
  savedName: string;
}) {
  useLanguage();
  const current = useRef<AbortController | null>(null);
  const [result, setResult] = useState<{
    text: string;
    candidates: PdfCandidate[];
    file: File;
    hash: string;
  } | null>(null);
  const [reading, setReading] = useState(false);
  const [page, setPage] = useState([0, 0]);
  const [error, setError] = useState("");
  useEffect(
    () => () => {
      current.current?.abort();
    },
    [],
  );

  async function read(file: File) {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    setResult(null);
    setError("");
    setReading(true);
    setPage([0, 0]);
    const timer = window.setTimeout(() => {
      controller.abort();
      if (current.current === controller) {
        setReading(false);
        setError("انتهت مهلة القراءة. جرّب ملفًا أصغر.");
      }
    }, 180_000);
    try {
      const { readProjectPdf } =
        await import("@/lib/projects/read-project-pdf");
      const pages = await readProjectPdf(
        file,
        controller.signal,
        (n, total) => {
          if (!controller.signal.aborted) setPage([n, total]);
        },
      );
      const hash =
        import.meta.env.MODE === "warsha-isolated"
          ? Array.from(
              new Uint8Array(
                await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
              ),
              (b) => b.toString(16).padStart(2, "0"),
            ).join("")
          : "";
      if (!controller.signal.aborted)
        setResult({
          text: pages.join("\n\n"),
          candidates: lineCandidates(pages),
          file,
          hash,
        });
    } catch (err) {
      if (!controller.signal.aborted) {
        const message = err instanceof Error ? err.message : "";
        setError(
          [
            "اختر ملف PDF حجمه حتى ٨ ميجابايت.",
            "الحد الأقصى 20 صفحة.",
            "لم يظهر نص مقروء في الملف.",
            "اختر ملف PDF سليمًا.",
          ].includes(message)
            ? message
            : "تعذّرت قراءة الملف. جرّب نسخة PDF سليمة وغير محمية.",
        );
      }
    } finally {
      clearTimeout(timer);
      if (current.current === controller && !controller.signal.aborted)
        setReading(false);
    }
  }
  const values = result ? proposals(result.text) : {};
  return (
    <div className="space-y-2 rounded-md border border-border p-3">
      <Label htmlFor="project-pdf">{tr("رفع PDF المشروع")}</Label>
      <Input
        id="project-pdf"
        type="file"
        accept=".pdf,application/pdf"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void read(file);
        }}
      />
      <p className="text-xs text-muted-foreground">
        {tr(
          "تُقرأ الصفحات على جهازك، مع التعرّف الآلي على النص المصوّر بالعربية والإنجليزية.",
        )}
      </p>
      {import.meta.env.MODE === "warsha-isolated" && (
        <p className="text-xs text-muted-foreground">
          {tr(
            "بعد اعتماد الملف وحفظ المشروع، تقدر تنزّل الأصل من نفس المتصفح.",
          )}
        </p>
      )}
      {savedName && (
        <p className="break-all text-sm">
          {tr("الملف المقروء")} · <bdi>{savedName}</bdi>
        </p>
      )}
      {reading && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status">
            {page[0]
              ? tr("قراءة الصفحة {0} من {1}", page[0], page[1])
              : tr("جارٍ التحميل…")}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              current.current?.abort();
              setReading(false);
            }}
          >
            {tr("إلغاء")}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {tr(error)}
        </p>
      )}
      {result && (
        <div className="space-y-2">
          <Label htmlFor="pdf-text">{tr("النص المقروء للمراجعة")}</Label>
          <textarea
            id="pdf-text"
            readOnly
            dir="auto"
            className="block min-h-32 w-full rounded-md border border-input p-2 text-sm"
            value={result.text}
          />
          {Object.entries(values).map(([field, value]) => (
            <p key={field} className="text-sm">
              {tr(
                field === "name"
                  ? "اسم المشروع"
                  : field === "customerName"
                    ? "اسم العميل"
                    : "نوع المشروع",
              )}{" "}
              · <bdi>{value}</bdi>
            </p>
          ))}
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              onApply(
                {
                  ...values,
                  candidates: result.candidates,
                  pdfName: result.file.name.slice(0, 180),
                  pdfHash: result.hash,
                },
                result.file,
              );
              setResult(null);
            }}
          >
            {tr(
              Object.keys(values).length
                ? "استخدام الحقول المقروءة"
                : "اعتماد الملف المقروء",
            )}
          </Button>
        </div>
      )}
    </div>
  );
}
