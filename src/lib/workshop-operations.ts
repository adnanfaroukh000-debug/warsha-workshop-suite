import { toast } from "sonner";
import { notifyPreviewOwner } from "./owner-alert";
import { translate as tr } from "./language";
import { piastresToDecimal } from "./money";
import { useSyncExternalStore } from "react";
import { todayInCairo } from "./customer-preview";
import type { CostMaterial } from "./piece-cost-api";
import type { CostUnit } from "./costing";
import type { EntryKind } from "./supplier/model";
import { MAX_AGGREGATE_PIASTRES } from "./money";
import { isIsoDate, MAX_AMOUNT } from "./supplier/model";
import { parseWholeQty, parseEgpToPiastres } from "./costing";
import { searchText } from "./projects/workspace";

export const cashCategories: Record<string, string> = {
  day_close: "إقفال الخزنة",
  sale_quote: "عرض سعر بيع",
  sale_bill: "فاتورة بيع",
  sale_receipt: "تحصيل فاتورة بيع",
  actual_cost: "تكلفة مشروع فعلية",
  opening: "رصيد افتتاحي",
  supplier: "سداد مورد",
  receipt: "سند قبض",
  expense: "سند صرف",
  salary: "صرف مرتب",
  bonus: "صرف بونص",
  advance: "صرف سلفة",
  recovery: "استرداد سلفة",
  reversal: "عكس حركة",
  collection: "تحصيل عميل",
};
export type Vendor = {
  id: string;
  name: string;
  address?: string;
  sells?: string;
  materials?: string;
  contact: string;
  terms: string;
};
export type Entry = {
  id: string;
  at: string;
  actor: string;
  day: string;
  ref: string;
};
export type Order = {
  id: string;
  vendor: string;
  ref: string;
  project: string;
  projectName: string;
  item: string;
  quantity: number;
  received: number;
};
export type Invoice = {
  id: string;
  order: string;
  vendor: string;
  ref: string;
  amount: number;
  due: string;
  paid: number;
};
export type Movement = Entry & {
  kind:
    | "supplier"
    | "order"
    | "receipt"
    | "invoice"
    | "cash"
    | "jotun"
    | "material"
    | "offer"
    | "spec";
  material?: string;
  previous?: number;
  priceEventId?: number;
  vendor: string;
  cash?: number;
  category?: string;
  customer?: string;
  employee?: string;
  month?: string;
  gross?: number;
  deduction?: number;
  advanceChange?: number;
  invoice?: string;
  allocations?: { id: string; amount: number }[];
  ledger?: EntryKind;
  delta?: number;
  reverses?: string;
  request?: string;
  payload?: string;
  note?: string;
  order?: string;
  project?: string;
  amount?: number;
  quantity?: number;
  quoteId?: string;
  saleId?: string;
  counted?: number;
  book?: number;
};
export type Offer = {
  id: string;
  material: string;
  vendor: string;
  ref: string;
  day: string;
  lead: number;
  baseMicros: number;
  packs: number;
  goods: number;
  freight: number;
  unitPrice: number;
  unit: CostUnit;
};
export type ProductSpec = {
  id: string;
  item: number;
  code: string;
  dimensions: string;
  finish: string;
  photo: string;
};
export type Operations = {
  specs: ProductSpec[];
  materials: CostMaterial[];
  offers: Offer[];
  vendors: Vendor[];
  orders: Order[];
  invoices: Invoice[];
  events: Movement[];
};
export const jotun: Vendor = {
  id: "jotun",
  name: "جوتن",
  contact: "",
  terms: "",
};
function storageKey(company: string) {
  return "warsha:operations:v1:" + company;
}
const changed = "warsha:operations-changed";
export function readOperations(company: string): Operations {
  const initial: Operations = {
    vendors: [jotun],
    orders: [],
    invoices: [],
    events: [],
    materials: [],
    offers: [],
    specs: [],
  };
  if (import.meta.env?.MODE !== "warsha-isolated" || !company) return initial;
  const raw = sessionStorage.getItem(storageKey(company));
  return raw ? { ...initial, ...JSON.parse(raw) } : initial;
}
export function changeOperations(
  company: string,
  edit: (s: Operations) => void,
) {
  if (!company || import.meta.env?.MODE !== "warsha-isolated")
    throw new Error("معاينة محلية فقط");
  const s = readOperations(company);
  const start = s.events.length;
  edit(s);
  const closedThrough = s.events
    .slice(0, start)
    .filter((e) => e.category === "day_close")
    .map((e) => e.day)
    .sort()
    .at(-1);
  if (
    closedThrough &&
    s.events
      .slice(start)
      .some((e) => e.cash !== undefined && e.day <= closedThrough)
  )
    throw new Error("الخزنة مقفلة لهذا اليوم.");
  sessionStorage.setItem(storageKey(company), JSON.stringify(s));
  window.dispatchEvent(new Event(changed));
  const additions = s.events.slice(start);
  if (additions.some((e) => e.cash !== undefined)) notifyPreviewOwner("cash");
  if (additions.some((e) => e.category === "day_close" && e.book !== e.counted))
    notifyPreviewOwner("variance");
  for (const e of s.events.slice(start))
    if (e.cash !== undefined) {
      toast.success(
        tr(
          "{0} · {1} ج.م · {2} · الرصيد {3} ج.م",
          tr(cashDirection(e.cash)),
          piastresToDecimal(Math.abs(e.cash)),
          [e.ref, e.note || tr(cashCategories[e.category ?? ""] ?? "")]
            .filter(Boolean)
            .join(" · "),
          piastresToDecimal(cashBalance(s, todayInCairo())),
        ),
        { id: "cash-" + e.id },
      );
    }
}
const listen = (fn: () => void) => {
  window.addEventListener(changed, fn);
  return () => window.removeEventListener(changed, fn);
};
export function useOperations(company: string) {
  useSyncExternalStore(
    listen,
    () => sessionStorage.getItem(storageKey(company)),
    () => null,
  );
  return readOperations(company);
}
export function header(actor: string, ref: string): Entry {
  return {
    id: crypto.randomUUID(),
    actor,
    ref,
    at: new Date().toISOString(),
    day: todayInCairo(),
  };
}
export function required(value: string) {
  if (!value.trim()) throw new Error("أكمل البيانات المطلوبة.");
  return value.trim();
}
export function quantity(raw: string) {
  const n = parseWholeQty(raw);
  if (!n) throw new Error("الكمية يجب أن تكون عددًا صحيحًا موجبًا.");
  return n;
}
export function amount(raw: string) {
  const n = parseEgpToPiastres(raw);
  if (n === null || n <= 0 || n > MAX_AMOUNT)
    throw new Error("أدخل مبلغًا صحيحًا بالجنيه والقرش.");
  return n;
}
export function addOrder(
  s: Operations,
  actor: string,
  order: Omit<Order, "received" | "id">,
) {
  if (
    !s.vendors.some((v) => v.id === order.vendor) ||
    !order.project ||
    !order.item.trim() ||
    !order.ref.trim()
  )
    throw new Error("أكمل البيانات المطلوبة.");
  if (s.orders.some((o) => searchText(o.ref) === searchText(order.ref)))
    throw new Error("رقم أمر الشراء مستخدم.");
  const event = header(actor, order.ref);
  s.orders.push({ ...order, id: event.id, received: 0 });
  s.events.push({
    ...event,
    kind: "order",
    vendor: order.vendor,
    order: event.id,
    project: order.project,
    quantity: order.quantity,
  });
}
export function receive(
  s: Operations,
  actor: string,
  id: string,
  ref: string,
  n: number,
) {
  const o = s.orders.find((row) => row.id === id);
  if (!o || n > o.quantity - o.received)
    throw new Error("الكمية تتجاوز المتبقي للاستلام.");
  if (
    s.events.some(
      (e) =>
        e.kind === "receipt" &&
        e.order === id &&
        searchText(e.ref) === searchText(ref),
    )
  )
    throw new Error("إذن الاستلام مسجل بالفعل.");
  o.received += n;
  s.events.push({
    ...header(actor, required(ref)),
    kind: "receipt",
    order: id,
    project: o.project,
    vendor: o.vendor,
    quantity: n,
  });
}
export function invoice(
  s: Operations,
  actor: string,
  id: string,
  ref: string,
  value: number,
  due: string,
) {
  const o = s.orders.find((row) => row.id === id);
  if (!o || !isIsoDate(due)) throw new Error("راجع الأمر وتاريخ الاستحقاق.");
  if (
    o.vendor === "jotun" &&
    !s.events.some((e) => e.ledger === "opening") &&
    sessionStorage.getItem("warsha:sample-jotun") !== "1"
  )
    throw new Error("هيّئ حساب جوتن قبل ربط الفاتورة.");
  const total = s.invoices.reduce(
    (n, i) => n + BigInt(i.amount - i.paid),
    BigInt(value),
  );
  if (total > BigInt(MAX_AGGREGATE_PIASTRES))
    throw new Error("الإجمالي يتجاوز الحد المسموح.");
  if (
    s.invoices.some(
      (i) => i.vendor === o.vendor && searchText(i.ref) === searchText(ref),
    )
  )
    throw new Error("فاتورة المورد مسجلة بالفعل.");
  const e = header(actor, required(ref));
  s.invoices.push({
    id: e.id,
    order: id,
    vendor: o.vendor,
    ref,
    amount: value,
    paid: 0,
    due,
  });
  s.events.push({
    ...e,
    kind: "invoice",
    order: id,
    project: o.project,
    vendor: o.vendor,
    invoice: e.id,
    amount: value,
    ...(o.vendor === "jotun" && { ledger: "invoice" as const, delta: value }),
  });
}
export function cashDirection(cash: number) {
  return cash < 0 ? "خصم" : cash > 0 ? "إيداع" : "تسوية";
}

export function cashBalance(s: Operations, until: string, before = false) {
  const total = s.events.reduce(
    (sum, e) =>
      sum +
      BigInt((before ? e.day < until : e.day <= until) ? (e.cash ?? 0) : 0),
    0n,
  );
  if (total > BigInt(MAX_AGGREGATE_PIASTRES) || total < 0n)
    throw new Error("رصيد الخزنة خارج الحدود.");
  return Number(total);
}
export function cashOpened(s: Operations) {
  return s.events.some((e) => e.category === "opening");
}
export function canCloseCashDay(s: Operations, day: string) {
  return (
    isIsoDate(day) &&
    day <= todayInCairo() &&
    s.events.some((e) => e.category === "opening" && e.day <= day) &&
    !s.events.some((e) => e.category === "day_close" && e.day >= day)
  );
}
export function closeCashDay(
  s: Operations,
  actor: string,
  day: string,
  counted: number,
  expected: number,
  note: string,
) {
  if (!canCloseCashDay(s, day)) throw new Error("راجع تاريخ الإقفال.");
  const book = cashBalance(s, day);
  if (
    book !== expected ||
    !Number.isSafeInteger(counted) ||
    counted < 0 ||
    counted > MAX_AGGREGATE_PIASTRES
  )
    throw new Error("تغيّر الرصيد أو أن قيمة الجرد غير صحيحة.");
  if (book !== counted && !note.trim()) throw new Error("اكتب سبب فرق الجرد.");
  s.events.push({
    ...header(actor, day),
    kind: "cash",
    category: "day_close",
    vendor: "",
    day,
    book,
    counted,
    note,
  });
}
export function postCash(s: Operations, e: Movement) {
  if (e.category === "opening" ? cashOpened(s) : !cashOpened(s))
    throw new Error("راجع الرصيد الافتتاحي للخزنة.");
  if (
    s.events.some(
      (row) =>
        row.cash !== undefined && searchText(row.ref) === searchText(e.ref),
    )
  )
    throw new Error("رقم السند مستخدم بالفعل.");
  if (
    e.cash === undefined ||
    !Number.isSafeInteger(e.cash) ||
    Math.abs(e.cash) > MAX_AMOUNT ||
    !e.ref.trim()
  )
    throw new Error("راجع بيانات السند.");
  const balance = cashBalance(s, e.day) + e.cash;
  if (balance < 0 || balance > MAX_AGGREGATE_PIASTRES)
    throw new Error("الرصيد المتاح لا يكفي أو يتجاوز الحد.");
  s.events.push(e);
}
export function settleInvoice(
  s: Operations,
  actor: string,
  id: string,
  ref: string,
  value: number,
) {
  const i = s.invoices.find((i) => i.id === id);
  if (!i || value > i.amount - i.paid)
    throw new Error("المبلغ أكبر من المتبقي للفاتورة.");
  const order = s.orders.find((o) => o.id === i.order);
  postCash(s, {
    ...header(actor, required(ref)),
    kind: "cash",
    category: "supplier",
    cash: -value,
    amount: value,
    invoice: id,
    order: i.order,
    project: order?.project ?? "",
    vendor: i.vendor,
    ...(i.vendor === "jotun" && { ledger: "payment", delta: -value }),
  });
  i.paid += value;
}
export function employeeAdvance(s: Operations, id: string) {
  return s.events
    .filter((e) => e.employee === id)
    .reduce((sum, e) => sum + (e.advanceChange ?? 0), 0);
}
export function payEmployee(
  s: Operations,
  actor: string,
  id: string,
  month: string,
  ref: string,
  kind: "salary" | "bonus" | "advance" | "recovery",
  value: number,
  deduct = 0,
  employeeName = "",
) {
  if (
    !Number.isSafeInteger(value) ||
    value <= 0 ||
    value > MAX_AMOUNT ||
    !Number.isSafeInteger(deduct) ||
    deduct < 0 ||
    !id
  )
    throw new Error("راجع بيانات السند.");
  const pay = kind === "salary" || kind === "bonus",
    debt = employeeAdvance(s, id);
  if (pay) {
    value -= s.events
      .filter(
        (e) => e.employee === id && e.month === month && e.category === kind,
      )
      .reduce((n, e) => n + (e.gross ?? 0), 0);
    if (value <= 0) throw new Error("تم صرف هذا الاستحقاق بالفعل.");
  }
  if (deduct > value || (kind === "recovery" ? value : deduct) > debt)
    throw new Error("الخصم أكبر من السلفة أو الاستحقاق.");
  postCash(s, {
    ...header(actor, required(ref)),
    kind: "cash",
    vendor: "",
    employee: id,
    month,
    category: kind,
    note: employeeName,
    gross: value,
    deduction: deduct,
    advanceChange:
      kind === "advance" ? value : kind === "recovery" ? -value : -deduct,
    cash: kind === "recovery" ? value : -(value - deduct),
  });
}
export function quoteUnit(
  goods: number,
  freight: number,
  packs: number,
  baseMicros: number,
) {
  const units = BigInt(packs) * BigInt(baseMicros);
  if (units <= 0n) throw new Error("راجع كمية العرض.");
  const price = (BigInt(goods + freight) * 1_000_000n + units / 2n) / units;
  if (price > BigInt(MAX_AMOUNT)) throw new Error("السعر يتجاوز الحد المسموح.");
  return Number(price);
}
export function saveVendor(s: Operations, vendor: Vendor, actor: string) {
  if (
    !vendor.name.trim() ||
    s.vendors.some(
      (v) =>
        v.id !== vendor.id && searchText(v.name) === searchText(vendor.name),
    )
  )
    throw new Error("اسم المورد مطلوب ويجب أن يكون مميزًا.");
  s.vendors = [
    ...s.vendors.filter((v) => v.id !== vendor.id),
    { ...vendor, name: vendor.name.trim() },
  ];
  s.events.push({
    ...header(actor, vendor.name),
    kind: "supplier",
    vendor: vendor.id,
  });
}

export const field = (form: FormData, name: string) =>
  String(form.get(name) ?? "").trim();
