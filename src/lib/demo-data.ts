/**
 * Fictitious, locally bundled dataset for the public read-only demo at /demo.
 * These are NOT real company records and never touch the backend — they exist
 * only so a visitor can review the design before creating an account.
 * Values mirror the owner-seeded demo company (integer piastres).
 */

export type DemoMaterial = {
  id: string;
  name: string;
  unit: string;
  stock: number;
  minStock: number;
  avgUnitCost: number;
  stockValue: number;
};

export type DemoProduct = {
  id: string;
  name: string;
  finishedQty: number;
  recipe: { material: string; qty: number; unitCost: number }[];
  labor: number;
  packaging: number;
  transport: number;
  other: number;
  price: number;
  unitCost: number;
  finishedValue: number;
};

export type DemoWorkOrder = {
  id: string;
  no: number;
  product: string;
  qty: number;
  status: "queued" | "working" | "completed";
  due: string;
  totalCost: number;
};

export type DemoSale = {
  id: string;
  no: number;
  product: string;
  customer: string;
  qty: number;
  unitPrice: number;
  revenue: number;
  cogs: number;
  profit: number;
  date: string;
};

export const DEMO_MATERIALS: DemoMaterial[] = [
  {
    id: "m1",
    name: "خشب زان",
    unit: "متر",
    stock: 99,
    minStock: 20,
    avgUnitCost: 9980,
    stockValue: 988020,
  },
  {
    id: "m2",
    name: "لوح MDF ‏18 مم",
    unit: "لوح",
    stock: 27,
    minStock: 5,
    avgUnitCost: 78000,
    stockValue: 2106000,
  },
  {
    id: "m3",
    name: "قماش كتان",
    unit: "متر",
    stock: 63,
    minStock: 15,
    avgUnitCost: 12000,
    stockValue: 756000,
  },
  {
    id: "m4",
    name: "دهان لاكيه",
    unit: "لتر",
    stock: 31,
    minStock: 10,
    avgUnitCost: 21000,
    stockValue: 651000,
  },
  {
    id: "m5",
    name: "مفصلات ومسامير",
    unit: "علبة",
    stock: 17,
    minStock: 5,
    avgUnitCost: 6000,
    stockValue: 102000,
  },
  {
    id: "m6",
    name: "ورق ذهب",
    unit: "دفتر",
    stock: 4,
    minStock: 10,
    avgUnitCost: 15000,
    stockValue: 60000,
  },
];

export const DEMO_PRODUCTS: DemoProduct[] = [
  {
    id: "p1",
    name: "برواز مرآة زان مذهّب",
    finishedQty: 1,
    recipe: [
      { material: "خشب زان", qty: 3, unitCost: 9500 },
      { material: "دهان لاكيه", qty: 1, unitCost: 21000 },
      { material: "ورق ذهب", qty: 1, unitCost: 15000 },
    ],
    labor: 15000,
    packaging: 3000,
    transport: 2000,
    other: 1000,
    price: 110000,
    unitCost: 85500,
    finishedValue: 85500,
  },
  {
    id: "p2",
    name: "كونسول مدخل MDF",
    finishedQty: 1,
    recipe: [
      { material: "لوح MDF ‏18 مم", qty: 1, unitCost: 78000 },
      { material: "دهان لاكيه", qty: 2, unitCost: 21000 },
      { material: "مفصلات ومسامير", qty: 1, unitCost: 6000 },
    ],
    labor: 35000,
    packaging: 6000,
    transport: 8000,
    other: 3000,
    price: 260000,
    unitCost: 178000,
    finishedValue: 178000,
  },
  {
    id: "p3",
    name: "بوف كتان مبطّن",
    finishedQty: 0,
    recipe: [
      { material: "خشب زان", qty: 2, unitCost: 9500 },
      { material: "قماش كتان", qty: 3, unitCost: 12000 },
      { material: "مفصلات ومسامير", qty: 1, unitCost: 6000 },
    ],
    labor: 20000,
    packaging: 4000,
    transport: 3000,
    other: 1000,
    price: 135000,
    unitCost: 89000,
    finishedValue: 0,
  },
];

export const DEMO_WORK_ORDERS: DemoWorkOrder[] = [
  {
    id: "w1",
    no: 1,
    product: "برواز مرآة زان مذهّب",
    qty: 4,
    status: "completed",
    due: "2026-10-15",
    totalCost: 342000,
  },
  {
    id: "w2",
    no: 2,
    product: "كونسول مدخل MDF",
    qty: 3,
    status: "completed",
    due: "2026-11-04",
    totalCost: 534000,
  },
  {
    id: "w3",
    no: 3,
    product: "بوف كتان مبطّن",
    qty: 5,
    status: "working",
    due: "2026-11-19",
    totalCost: 445000,
  },
  {
    id: "w4",
    no: 4,
    product: "برواز مرآة زان مذهّب",
    qty: 2,
    status: "queued",
    due: "2026-11-26",
    totalCost: 171000,
  },
];

export const DEMO_SALES: DemoSale[] = [
  {
    id: "s1",
    no: 1,
    product: "برواز مرآة زان مذهّب",
    customer: "معرض بيت الفن (توضيحي)",
    qty: 2,
    unitPrice: 115000,
    revenue: 230000,
    cogs: 171000,
    profit: 59000,
    date: "2026-10-10",
  },
  {
    id: "s2",
    no: 2,
    product: "برواز مرآة زان مذهّب",
    customer: "عميل أفراد (توضيحي)",
    qty: 1,
    unitPrice: 110000,
    revenue: 110000,
    cogs: 85500,
    profit: 24500,
    date: "2026-11-02",
  },
  {
    id: "s3",
    no: 3,
    product: "كونسول مدخل MDF",
    customer: "فندق النيل (توضيحي)",
    qty: 2,
    unitPrice: 250000,
    revenue: 500000,
    cogs: 356000,
    profit: 144000,
    date: "2026-11-09",
  },
];
