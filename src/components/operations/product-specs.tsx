import { ProductPhoto } from "@/components/price-list/product-photo";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { pdfCatalogKey, readPdfCatalog } from "@/lib/pdf-import/catalog";
import { useFinanceRead } from "@/lib/projects/identity";
import { translate as tr } from "@/lib/language";
import { searchText } from "@/lib/projects/workspace";
import {
  field,
  useOperations,
  header,
  required,
} from "@/lib/workshop-operations";
import { Field, OperationForm } from "./forms";

export default function ProductSpecs({
  company,
  actor,
}: {
  company: string;
  actor: string;
}) {
  const key = pdfCatalogKey(company),
    q = useQuery({
      queryKey: key,
      queryFn: ({ signal }) => readPdfCatalog(company, signal),
    }),
    pieces = useFinanceRead(q, key).data?.pieces ?? [];
  const s = useOperations(company),
    [photo, setPhoto] = useState(""),
    [ready, setReady] = useState(true),
    [error, setError] = useState("");
  return (
    <details
      open={
        s.specs.some((x) => "#" + x.id === window.location.hash) || undefined
      }
      className="mb-4 space-y-3 rounded border p-3"
    >
      <summary>{tr("بطاقات مواصفات المنتجات")}</summary>
      <OperationForm
        company={company}
        title="حفظ نسخة منتج"
        after={() => {
          setPhoto("");
          setError("");
        }}
        write={(st, f) => {
          const item = Number(field(f, "item")),
            code = required(field(f, "code")),
            dimensions = required(field(f, "dimensions")),
            finish = required(field(f, "finish"));
          if (!pieces.some((p) => p.key === item) || !ready || error)
            throw new Error("راجع القطعة والصورة.");
          if (st.specs.some((x) => searchText(x.code) === searchText(code)))
            throw new Error("كود النسخة مستخدم.");
          const e = header(actor, code);
          st.specs.push({ id: e.id, item, code, dimensions, finish, photo });
          st.events.push({ ...e, kind: "spec", vendor: "" });
        }}
      >
        <Field
          name="item"
          label="القطعة الأساسية"
          choices={pieces.map((p) => [String(p.key), p.name])}
        />
        <Field name="code" label="كود النسخة" />
        <Field name="dimensions" label="المقاسات والوحدة" />
        <Field name="finish" label="التشطيب" />
        <label className="grid text-sm">
          {tr("صورة النسخة (اختياري)")}
          <input
            type="file"
            accept="image/png,image/jpeg"
            disabled={!ready}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              setPhoto("");
              setError("");
              if (!file) return;
              setReady(false);
              try {
                if (
                  !["image/png", "image/jpeg"].includes(file.type) ||
                  file.size > 4_000_000
                )
                  throw new Error();
                const bmp = await createImageBitmap(file);
                try {
                  const longest = Math.max(bmp.width, bmp.height);
                  if (longest <= 1600 && file.size <= 360_000) {
                    const reader = new FileReader();
                    const original = await new Promise<string>(
                      (resolve, reject) => {
                        reader.onload = () =>
                          typeof reader.result === "string"
                            ? resolve(reader.result)
                            : reject(new Error());
                        reader.onerror = () => reject(reader.error);
                        reader.readAsDataURL(file);
                      },
                    );
                    setPhoto(original);
                  } else {
                    const canvas = document.createElement("canvas");
                    const scale = Math.min(1, 1600 / longest);
                    canvas.width = Math.max(1, Math.round(bmp.width * scale));
                    canvas.height = Math.max(1, Math.round(bmp.height * scale));
                    const ctx = canvas.getContext("2d");
                    if (!ctx) throw new Error();
                    ctx.imageSmoothingQuality = "high";
                    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
                    setPhoto(canvas.toDataURL("image/webp", 0.92));
                  }
                } finally {
                  bmp.close();
                }
              } catch {
                setError("اختر صورة PNG أو JPEG حتى ٤ ميجابايت.");
              } finally {
                setReady(true);
              }
            }}
          />
        </label>
        {error && <p role="alert">{tr(error)}</p>}
      </OperationForm>
      <ul className="grid gap-2 sm:grid-cols-2">
        {s.specs.map((x) => {
          const p = pieces.find((p) => p.key === x.item),
            url = x.photo || p?.imageUrl;
          return (
            <li id={x.id} key={x.id} className="rounded border p-3">
              {url && (
                <ProductPhoto
                  src={url}
                  name={[p?.name, x.code].filter(Boolean).join(" · ")}
                  className="h-24 max-w-full object-contain"
                />
              )}
              <strong>
                {x.code} · {p?.name}
              </strong>
              <p>
                {x.dimensions} · {x.finish}
              </p>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
