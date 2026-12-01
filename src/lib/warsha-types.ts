/** Row shapes returned by the external backend (RLS-filtered per the caller's role). */

export type AppRole =
  | "owner"
  | "admin"
  | "manager"
  | "accountant"
  | "auditor"
  | "viewer"
  | "warehouse"
  | "factory";
export type WorkOrderStatus = "queued" | "working" | "completed";
export type MovementKind =
  | "material_receive"
  | "material_issue"
  | "material_consume"
  | "product_in"
  | "product_sale";

export type Membership = {
  company_id: string;
  company_name: string;
  is_demo: boolean;
  role: AppRole;
  preview_role: AppRole | null;
  effective_role: AppRole;
  membership_revision?: string;
};

export type BootstrapResult = {
  email_verified: boolean;
  email: string | null;
  memberships: Membership[];
};

export type RawMaterial = {
  id: string;
  company_id: string;
  name: string;
  unit: string;
  stock_qty: number;
  min_stock: number;
  created_at: string;
  updated_at: string;
};

export type RawMaterialFinance = {
  material_id: string;
  company_id: string;
  stock_value_piastres: number;
  last_unit_cost_piastres: number;
  updated_at: string;
};

export type Product = {
  id: string;
  company_id: string;
  name: string;
  finished_qty: number;
  created_at: string;
  updated_at: string;
};

export type ProductRecipeItem = {
  product_id: string;
  material_id: string;
  company_id: string;
  qty_per_piece: number;
};

export type ProductFinance = {
  product_id: string;
  company_id: string;
  labor_piastres: number;
  packaging_piastres: number;
  transport_piastres: number;
  other_overhead_piastres: number;
  suggested_price_piastres: number;
  finished_value_piastres: number;
  updated_at: string;
};

export type WorkOrder = {
  id: string;
  order_no: number;
  company_id: string;
  product_id: string;
  product_name: string;
  quantity: number;
  due_date: string | null;
  note: string | null;
  status: WorkOrderStatus;
  created_by: string;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
};

export type WorkOrderCosts = {
  work_order_id: string;
  company_id: string;
  materials_cost_piastres: number;
  labor_piastres: number;
  overhead_piastres: number;
  total_cost_piastres: number;
  unit_cost_piastres: number | string;
  created_at: string;
};

export type Sale = {
  id: string;
  sale_no: number;
  company_id: string;
  product_id: string;
  product_name: string;
  customer_name: string;
  quantity: number;
  unit_price_piastres: number;
  revenue_piastres: number;
  unit_cost_piastres: number | string;
  cogs_piastres: number;
  gross_profit_piastres: number;
  sale_date: string;
  created_by: string;
  created_at: string;
};

export type StockMovement = {
  id: string;
  company_id: string;
  kind: MovementKind;
  material_id: string | null;
  product_id: string | null;
  item_name: string;
  quantity: number;
  balance_after: number;
  reason: string | null;
  work_order_id: string | null;
  sale_id: string | null;
  created_by: string;
  created_at: string;
};

export type StockMovementCost = {
  movement_id: string;
  company_id: string;
  unit_cost_piastres: number | string;
  total_cost_piastres: number;
};

export type CompanyMember = {
  id: string;
  company_id: string;
  user_id: string;
  email: string;
  role: AppRole;
  preview_role: AppRole | null;
  active: boolean;
  created_at: string;
};

export type Invitation = {
  id: string;
  company_id: string;
  email: string;
  role: AppRole;
  status: "pending" | "accepted" | "revoked";
  invited_by: string;
  created_at: string;
  role_change_user_id?: string | null;
};

export type AuditLog = {
  id: number;
  company_id: string;
  actor_id: string | null;
  actor_email: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
};

export const ROLE_LABELS: Record<AppRole, string> = {
  admin: "أدمن",
  owner: "المالك",
  manager: "مدير",
  accountant: "محاسب",
  auditor: "مراجع",
  viewer: "مشاهد",
  warehouse: "أمين مخزن",
  factory: "عامل مصنع",
};

export const ROLE_DESCRIPTIONS: Record<AppRole, string> = {
  owner: "كل الصلاحيات: المالية والمخزون والإنتاج والفريق والتدقيق",
  admin: "عرض أعضاء الفريق وأدوارهم",
  manager: "متابعة المشاريع للقراءة فقط",
  accountant: "المالية والتكاليف والتوريد والمبيعات والتقارير",
  auditor: "قراءة سجل التدقيق دون التفاصيل المالية",
  viewer: "عرض نظرة عامة غير مالية",
  warehouse:
    "الكميات وتعريف الخامات والصرف وحركات المخزون — بلا أي بيانات مالية",
  factory:
    "حساب العامل وحالة نشاطه فقط حاليًا — بلا أسعار أو تكاليف أو إدارة فريق",
};

export const MOVEMENT_LABELS: Record<MovementKind, string> = {
  material_receive: "توريد خامة",
  material_issue: "صرف خامة",
  material_consume: "استهلاك إنتاج",
  product_in: "إنتاج مكتمل",
  product_sale: "بيع",
};

export const STATUS_LABELS: Record<WorkOrderStatus, string> = {
  queued: "في الانتظار",
  working: "قيد التنفيذ",
  completed: "مكتمل",
};
