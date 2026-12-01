import { MAX_AGGREGATE_PIASTRES } from "@/lib/money";
/** Projects domain: strict parsing of server-resolved evidence + draft validation. Server arithmetic is authoritative; `summarize` mirrors it for tests. */
import { COST_UNITS, EXPENSE_LABELS, type CostUnit } from "@/lib/costing";

export type CostSource = "recipe" | "declared_pdf" | "unknown";
export const COST_SOURCES: CostSource[] = ["recipe", "declared_pdf", "unknown"];
export const COST_SOURCE_LABELS: Record<CostSource, string> = {
  recipe: "تفاصيل التصنيع المحسوبة",
  declared_pdf: "تكلفة مستوردة من PDF",
  unknown: "غير معروفة",
};
export type SupplierKey = "jotun" | null;
export const SUPPLIER_OPTIONS: { value: "none" | "jotun"; label: string }[] = [
  { value: "none", label: "غير محدد" },
  { value: "jotun", label: "جوتن" },
];
export function supplierLabel(s: SupplierKey) {
  return s === "jotun" ? "جوتن" : "غير محدد";
}
export type SellingBasis = "override" | "fictional_default" | "missing";
export const MAX_LINES = 200;
export const MAX_QUANTITY = 100_000;
export const MAX_TOTAL = MAX_AGGREGATE_PIASTRES;
const MAX_UNIT = 10_000_000_000;

export type MaterialEvidence = {
  material_id: string;
  material_name: string;
  unit: CostUnit;
  material_version: number;
  quantity_micros: number;
  price_piastres: number;
};
export type RecipeEvidence = {
  kind: "recipe";
  version: number;
  saved_at: string;
  historical_total_piastres: number;
  current_total_piastres: number;
  lines: MaterialEvidence[];
  expenses: Record<keyof typeof EXPENSE_LABELS, number>;
  materials_changed: boolean;
};
export type DeclaredEvidence = {
  kind: "declared_pdf";
  version: number;
  cost_piastres: number;
  filename: string;
  source_page: number;
  imported_at: string;
};
export type ResolvedLine = {
  specId?: string;
  specification?: string;
  item_key: number;
  name: string;
  quantity: number;
  cost_source: CostSource;
  unit_cost_piastres: number | null;
  line_cost_piastres: number | null;
  evidence: RecipeEvidence | DeclaredEvidence | null;
  available: { recipe: boolean; declared_pdf: boolean };
  unit_selling_piastres: number | null;
  line_selling_piastres: number | null;
  selling_version: number;
  selling_basis: SellingBasis;
};
export type Totals = {
  cost_known_piastres: number;
  cost_unknown_count: number;
  cost_total_piastres: number | null;
  selling_known_piastres: number;
  selling_unknown_count: number;
  selling_total_piastres: number | null;
};

export function sumProjectTotals(items: readonly Totals[]): Totals | null {
  let cost = 0n,
    selling = 0n;
  let unknownCost = 0,
    unknownSelling = 0;
  const cap = BigInt(MAX_TOTAL);
  for (const item of items) {
    cost += BigInt(item.cost_known_piastres);
    selling += BigInt(item.selling_known_piastres);
    unknownCost += item.cost_unknown_count;
    unknownSelling += item.selling_unknown_count;
    if (cost > cap || selling > cap) return null;
  }
  return {
    cost_known_piastres: Number(cost),
    cost_unknown_count: unknownCost,
    cost_total_piastres: unknownCost ? null : Number(cost),
    selling_known_piastres: Number(selling),
    selling_unknown_count: unknownSelling,
    selling_total_piastres: unknownSelling ? null : Number(selling),
  };
}
export type ProjectPreview = Totals & {
  company_id: string;
  lines: ResolvedLine[];
  fingerprint: string;
  observed_at: string;
};
type ProjectDetails = {
  deliverySite?: string;
  customerId?: string;
  stage?: string;
  due?: string;
  customerName?: string;
  projectType?: string;
  pdfName?: string;
  pdfHash?: string;
};
export type ProjectRevision = Totals &
  ProjectDetails & {
    company_id: string;
    project_id: string;
    parent_project_id?: string;
    version: number;
    name: string;
    notes: string | null;
    supplier_key: SupplierKey;
    lines: ResolvedLine[];
    fingerprint: string;
    created_at: string;
    actor_id: string;
    head_version?: number;
    history?: { version: number; created_at: string; name: string }[];
    replayed?: boolean;
  };
export type ProjectSummary = Totals &
  ProjectDetails & {
    id: string;
    version: number;
    updated_at: string;
    name: string;
    supplier_key: SupplierKey;
    line_count: number;
  };
export type ProjectsSearch = {
  project?: string;
  customer?: string;
  customerId?: string;
  tab?: "subprojects";
};
export function isProjectId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
  );
}

const bad = (m = "بيانات مشروع غير صالحة") => new Error(m);
function obj(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw bad();
  return v as Record<string, unknown>;
}
function int(v: unknown, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < min || v > max)
    throw bad("قيمة رقمية غير صالحة");
  return v;
}
function money(v: unknown, max = MAX_TOTAL): number | null {
  return v === null ? null : int(v, 0, max);
}
function str(v: unknown, max = 2000): string {
  if (typeof v !== "string" || v.length > max) throw bad();
  return v;
}
function date(v: unknown): string {
  const s = str(v, 64);
  if (!Number.isFinite(Date.parse(s))) throw bad();
  return s;
}
function supplier(v: unknown): SupplierKey {
  if (v === null || v === undefined) return null;
  if (v === "jotun") return "jotun";
  throw bad();
}

function evidence(
  v: unknown,
  src: CostSource,
): RecipeEvidence | DeclaredEvidence | null {
  if (v === null || v === undefined) return null;
  const r = obj(v);
  if (src === "recipe") {
    const lines = r["current_lines"];
    const ex = obj(r["expenses"]);
    if (!Array.isArray(lines) || lines.length > 100) throw bad();
    const expenses = Object.fromEntries(
      Object.keys(EXPENSE_LABELS).map((k) => [k, int(ex[k], 0, MAX_UNIT)]),
    ) as RecipeEvidence["expenses"];
    return {
      kind: "recipe",
      version: int(r["version"], 1, 2147483647),
      saved_at: date(r["saved_at"]),
      historical_total_piastres: int(
        r["historical_total_piastres"],
        0,
        MAX_UNIT,
      ),
      current_total_piastres: int(r["current_total_piastres"], 0, MAX_UNIT),
      materials_changed: r["materials_changed"] === true,
      expenses,
      lines: lines.map((l) => {
        const m = obj(l);
        const u = m["unit"];
        if (!COST_UNITS.includes(u as CostUnit)) throw bad();
        return {
          material_id: str(m["material_id"], 64),
          material_name: str(m["material_name"], 120),
          unit: u as CostUnit,
          material_version: int(m["material_version"], 1, 2147483647),
          quantity_micros: int(m["quantity_micros"], 1, 100_000_000_000),
          price_piastres: int(m["price_piastres"], 0, MAX_UNIT),
        };
      }),
    };
  }
  if (src === "declared_pdf")
    return {
      kind: "declared_pdf",
      version: int(r["version"], 1, 2147483647),
      cost_piastres: int(r["cost_piastres"], 0, MAX_UNIT),
      filename: str(r["filename"], 180),
      source_page: int(r["source_page"], 1, 20),
      imported_at: date(r["imported_at"]),
    };
  throw bad();
}
export function parseResolvedLine(v: unknown): ResolvedLine {
  const r = obj(v);
  const src = r["cost_source"];
  if (!COST_SOURCES.includes(src as CostSource)) throw bad();
  const quantity = int(r["quantity"], 1, MAX_QUANTITY);
  const unitCost = money(r["unit_cost_piastres"], MAX_UNIT);
  const unitSell = money(r["unit_selling_piastres"], MAX_UNIT);
  const lineCost = money(r["line_cost_piastres"]);
  const lineSell = money(r["line_selling_piastres"]);
  if (
    (unitCost === null) !== (lineCost === null) ||
    (unitCost !== null && lineCost !== unitCost * quantity)
  )
    throw bad("إجمالي سطر غير متسق");
  if (
    (unitSell === null) !== (lineSell === null) ||
    (unitSell !== null && lineSell !== unitSell * quantity)
  )
    throw bad("إجمالي سطر غير متسق");
  const basis = r["selling_basis"];
  if (
    basis !== "override" &&
    basis !== "fictional_default" &&
    basis !== "missing"
  )
    throw bad();
  if ((basis === "missing") !== (unitSell === null)) throw bad();
  const ev = evidence(r["cost_evidence"], src as CostSource);
  if ((ev === null) !== (unitCost === null)) throw bad();
  const av = obj(r["available_sources"]);
  return {
    ...(typeof r["spec_id"] === "string" && {
      specId: str(r["spec_id"], 64),
      specification: str(r["specification"], 600),
    }),
    item_key: int(r["item_key"], 1, 2147483647),
    name: str(r["name"], 120),
    quantity,
    cost_source: src as CostSource,
    unit_cost_piastres: unitCost,
    line_cost_piastres: lineCost,
    evidence: ev,
    available: {
      recipe: av["recipe"] === true,
      declared_pdf: av["declared_pdf"] === true,
    },
    unit_selling_piastres: unitSell,
    line_selling_piastres: lineSell,
    selling_version: int(r["selling_version"], 0, 2147483647),
    selling_basis: basis,
  };
}
function totals(r: Record<string, unknown>, lines?: ResolvedLine[]): Totals {
  const t: Totals = {
    cost_known_piastres: int(r["cost_known_piastres"], 0, MAX_TOTAL),
    cost_unknown_count: int(r["cost_unknown_count"], 0, MAX_LINES),
    cost_total_piastres: money(r["cost_total_piastres"]),
    selling_known_piastres: int(r["selling_known_piastres"], 0, MAX_TOTAL),
    selling_unknown_count: int(r["selling_unknown_count"], 0, MAX_LINES),
    selling_total_piastres: money(r["selling_total_piastres"]),
  };
  if (
    (t.cost_unknown_count === 0) !== (t.cost_total_piastres !== null) ||
    (t.selling_unknown_count === 0) !== (t.selling_total_piastres !== null)
  )
    throw bad("إجمالي غير متسق");
  if (lines) {
    const s = summarize(lines);
    if (
      s.cost_known_piastres !== t.cost_known_piastres ||
      s.cost_unknown_count !== t.cost_unknown_count ||
      s.selling_known_piastres !== t.selling_known_piastres ||
      s.selling_unknown_count !== t.selling_unknown_count
    )
      throw bad("إجمالي غير متسق مع الأسطر");
  }
  return t;
}
function lines(v: unknown): ResolvedLine[] {
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_LINES) throw bad();
  return v.map(parseResolvedLine);
}
/** SHA-256 hex (64 lowercase hex chars), matching the SQL CHECK. */
export function fingerprint(v: unknown): string {
  if (typeof v !== "string" || !/^[a-f0-9]{64}$/.test(v)) throw bad();
  return v;
}
export function parsePreview(v: unknown, company: string): ProjectPreview {
  const r = obj(v);
  if (r["company_id"] !== company) throw bad("بيانات شركة غير صالحة");
  const l = lines(r["lines"]);
  const fp = fingerprint(r["fingerprint"]);
  return {
    ...totals(r, l),
    company_id: company,
    lines: l,
    fingerprint: fp,
    observed_at: date(r["observed_at"]),
  };
}
export function parseRevision(
  v: unknown,
  company: string,
  project?: string,
): ProjectRevision {
  const r = obj(v);
  if (r["company_id"] !== company || (project && r["project_id"] !== project))
    throw bad("بيانات شركة غير صالحة");
  const parent = r["parent_project_id"];
  if (parent != null && (!isProjectId(parent) || parent === r["project_id"]))
    throw bad();
  const l = lines(r["lines"]);
  const history =
    r["history"] === undefined
      ? undefined
      : (Array.isArray(r["history"]) ? r["history"] : []).map((h) => {
          const x = obj(h);
          return {
            version: int(x["version"], 1, 2147483647),
            created_at: date(x["created_at"]),
            name: str(x["name"], 120),
          };
        });
  return {
    ...totals(r, l),
    company_id: company,
    project_id: str(r["project_id"], 64),
    version: int(r["version"], 1, 2147483647),
    name: str(r["name"], 120),
    ...readDetails(r["notes"] === null ? null : str(r["notes"])),
    supplier_key: supplier(r["supplier_key"]),
    lines: l,
    fingerprint: fingerprint(r["fingerprint"]),
    created_at: date(r["created_at"]),
    actor_id: str(r["actor_id"], 64),
    ...(parent != null ? { parent_project_id: parent } : {}),
    ...(r["head_version"] !== undefined
      ? { head_version: int(r["head_version"], 1, 2147483647) }
      : {}),
    ...(history ? { history } : {}),
    ...(typeof r["replayed"] === "boolean" ? { replayed: r["replayed"] } : {}),
  };
}
export function parseSummary(v: unknown): ProjectSummary {
  const r = obj(v);
  return {
    ...totals(r),
    ...(typeof r["notes"] === "string" && readDetails(r["notes"])),
    id: str(r["id"], 64),
    version: int(r["version"], 1, 2147483647),
    updated_at: date(r["updated_at"]),
    name: str(r["name"], 120),
    supplier_key: supplier(r["supplier_key"]),
    line_count: int(r["line_count"], 1, MAX_LINES),
  };
}

/** Mirrors SQL `_project_resolve` totals: unknown never becomes 0; explicit 0 is known; hard cap at MAX_AGGREGATE_PIASTRES. */
export function summarize(
  rows: {
    unit_cost_piastres: number | null;
    unit_selling_piastres: number | null;
    quantity: number;
  }[],
): Totals {
  let ck = 0n,
    sk = 0n,
    cu = 0,
    su = 0;
  const cap = BigInt(MAX_TOTAL);
  for (const r of rows) {
    if (r.unit_cost_piastres === null) cu++;
    else ck += BigInt(r.unit_cost_piastres) * BigInt(r.quantity);
    if (r.unit_selling_piastres === null) su++;
    else sk += BigInt(r.unit_selling_piastres) * BigInt(r.quantity);
    if (ck > cap || sk > cap)
      throw new Error("إجمالي المشروع يتجاوز الحد المسموح");
  }
  return {
    cost_known_piastres: Number(ck),
    cost_unknown_count: cu,
    cost_total_piastres: cu === 0 ? Number(ck) : null,
    selling_known_piastres: Number(sk),
    selling_unknown_count: su,
    selling_total_piastres: su === 0 ? Number(sk) : null,
  };
}

export type DraftLine = {
  specId?: string;
  item_key: number | null;
  quantity: string;
  cost_source: CostSource | null;
};
export type PdfCandidate = { page: number; text: string; quantity: string };
export type ProjectDraft = ProjectDetails & {
  candidates?: PdfCandidate[];
  name: string;
  notes: string;
  supplier: SupplierKey;
  lines: DraftLine[];
};
// Store the reviewed fields in the same immutable revision and idempotent write as its notes.
const detailsPrefix = "[warsha:project:v1]\n";
function writeDetails(d: ProjectDraft) {
  const fields = [
    d.customerName?.trim() ?? "",
    d.projectType?.trim() ?? "",
    d.pdfName ?? "",
  ];
  const notes = d.notes.trim();
  const extra = [
    d.stage ?? "",
    d.due ?? "",
    d.customerId ?? "",
    d.deliverySite ?? "",
  ];
  if (![...fields, ...extra].some(Boolean) && !notes.startsWith(detailsPrefix))
    return notes;
  return (
    detailsPrefix +
    JSON.stringify([...fields, notes, d.pdfHash ?? "", ...extra])
  );
}
function readDetails(
  raw: string | null,
): ProjectDetails & { notes: string | null } {
  if (raw?.startsWith(detailsPrefix)) {
    try {
      const values = JSON.parse(raw.slice(detailsPrefix.length));
      if (
        Array.isArray(values) &&
        [4, 5, 8, 9].includes(values.length) &&
        values.every((value) => typeof value === "string")
      ) {
        const [
          customerName = "",
          projectType = "",
          pdfName = "",
          notes,
          pdfHash = "",
          stage,
          due,
          customerId,
          deliverySite,
        ] = values;
        return {
          customerName,
          projectType,
          pdfName,
          ...(deliverySite && { deliverySite }),
          ...(stage && { stage }),
          ...(due && { due }),
          ...(customerId && { customerId }),
          notes: notes || null,
          ...(/^[a-f0-9]{64}$/.test(pdfHash) && { pdfHash }),
        };
      }
    } catch {
      /* Older, free-form notes are displayed verbatim. */
    }
  }
  return { notes: raw };
}
export type PayloadLine = {
  spec_id?: string;
  item_key: number;
  quantity: number;
  cost_source: CostSource;
};
export const emptyDraft = (): ProjectDraft => ({
  name: "",
  notes: "",
  supplier: null,
  lines: [],
});

const AR = "٠١٢٣٤٥٦٧٨٩",
  FA = "۰۱۲۳۴۵۶۷۸۹";
export function parseQuantity(raw: string): number | null {
  const s = raw
    .trim()
    .replace(/[٠-٩۰-۹]/g, (c) =>
      String(Math.max(AR.indexOf(c), FA.indexOf(c))),
    );
  if (!/^[1-9]\d{0,5}$/.test(s)) return null;
  const n = Number(s);
  return n <= MAX_QUANTITY ? n : null;
}
export function validateDraft(
  d: ProjectDraft,
  registered: Set<number>,
):
  | { ok: true; lines: PayloadLine[]; name: string; notes: string | null }
  | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const name = d.name.trim();
  const notes = writeDetails(d);
  if (name.length < 1 || name.length > 120)
    errors.push("اكتب اسم المشروع (حتى 120 حرفًا).");
  if (notes.length > 2000)
    errors.push(
      d.customerName || d.projectType || d.pdfName
        ? "بيانات المشروع طويلة. اختصر الملاحظات ثم أعد المراجعة."
        : "الملاحظات حتى 2000 حرف.",
    );
  if (d.lines.length < 1) errors.push("أضف قطعة واحدة على الأقل.");
  if (d.lines.length > MAX_LINES) errors.push(`الحد ${MAX_LINES} قطعة.`);
  const seen = new Set<string>();
  const out: PayloadLine[] = [];
  d.lines.forEach((l, i) => {
    const n = i + 1;
    if (l.item_key === null || !registered.has(l.item_key)) {
      errors.push(`السطر ${n}: اختر قطعة مسجلة.`);
      return;
    }
    const key = JSON.stringify([l.item_key, l.specId ?? ""]);
    if (seen.has(key)) errors.push(`السطر ${n}: القطعة مكررة.`);
    seen.add(key);
    const q = parseQuantity(l.quantity);
    if (q === null)
      errors.push(`السطر ${n}: الكمية عدد صحيح موجب حتى ${MAX_QUANTITY}.`);
    if (l.cost_source === null)
      errors.push(`السطر ${n}: اختر مصدر التكلفة صراحةً.`);
    if (q !== null && l.cost_source !== null)
      out.push({
        ...(l.specId && { spec_id: l.specId }),
        item_key: l.item_key,
        quantity: q,
        cost_source: l.cost_source,
      });
  });
  return errors.length
    ? { ok: false, errors }
    : { ok: true, lines: out, name, notes: notes || null };
}
export function draftFromRevision(r: ProjectRevision): ProjectDraft {
  return {
    name: r.name,
    ...(r.deliverySite && { deliverySite: r.deliverySite }),
    notes: r.notes ?? "",
    ...(r.stage && { stage: r.stage }),
    ...(r.due && { due: r.due }),
    ...(r.customerId && { customerId: r.customerId }),
    ...(r.customerName && { customerName: r.customerName }),
    ...(r.projectType && { projectType: r.projectType }),
    ...(r.pdfName && { pdfName: r.pdfName }),
    ...(r.pdfHash && { pdfHash: r.pdfHash }),
    supplier: r.supplier_key,
    lines: r.lines.map((l) => ({
      ...(l.specId && { specId: l.specId }),
      item_key: l.item_key,
      quantity: String(l.quantity),
      cost_source: l.cost_source,
    })),
  };
}
export const draftSignature = (d: ProjectDraft) => JSON.stringify(d);

export type PieceReport = {
  company_id: string;
  item_key: number;
  name: string;
  observed_at: string;
  selling_piastres: number | null;
  selling_version: number;
  selling_basis: SellingBasis;
  selling_updated_at: string | null;
  recipe: RecipeEvidence | null;
  declared: DeclaredEvidence | null;
};
export function parsePieceReport(
  v: unknown,
  company: string,
  key: number,
): PieceReport {
  const r = obj(v);
  if (r["company_id"] !== company || r["item_key"] !== key)
    throw bad("بيانات شركة غير صالحة");
  const basis = r["selling_basis"];
  if (
    basis !== "override" &&
    basis !== "fictional_default" &&
    basis !== "missing"
  )
    throw bad();
  const sell = money(r["selling_piastres"], MAX_UNIT);
  if ((basis === "missing") !== (sell === null)) throw bad();
  return {
    company_id: company,
    item_key: key,
    name: str(r["name"], 120),
    observed_at: date(r["observed_at"]),
    selling_piastres: sell,
    selling_version: int(r["selling_version"], 0, 2147483647),
    selling_basis: basis,
    selling_updated_at:
      r["selling_updated_at"] === null ? null : date(r["selling_updated_at"]),
    recipe: evidence(r["recipe"], "recipe") as RecipeEvidence | null,
    declared: evidence(
      r["declared"],
      "declared_pdf",
    ) as DeclaredEvidence | null,
  };
}
