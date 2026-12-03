/**
 * Data access for ورشة. Reads go through RLS-filtered SELECTs; every business
 * write goes through a role-checked SECURITY DEFINER RPC in the external
 * backend — never a direct table write from the client.
 */
import { externalSupabase } from "@/integrations/external/client";
import { safeError } from "@/lib/safe-errors";
import type {
  AppRole,
  AuditLog,
  BootstrapResult,
  CompanyMember,
  Invitation,
  Product,
  ProductFinance,
  ProductRecipeItem,
  RawMaterial,
  RawMaterialFinance,
  Sale,
  StockMovement,
  StockMovementCost,
  WorkOrder,
  WorkOrderCosts,
} from "@/lib/warsha-types";

function unwrap<T>(
  data: T | null,
  error: { message: string; hint?: string | null } | null,
): T {
  if (error) {
    throw safeError(error);
  }
  return data as T;
}

// ---------- session bootstrap ----------

export async function bootstrapSession(): Promise<BootstrapResult> {
  const { data, error } = await externalSupabase.rpc("bootstrap_session");
  return unwrap(data as BootstrapResult | null, error);
}

// ---------- company & team ----------

export async function updateCompany(companyId: string, name: string) {
  const { error } = await externalSupabase.rpc("update_company", {
    _company: companyId,
    _name: name,
  });
  unwrap(null, error);
}

export async function listMembers(companyId: string): Promise<CompanyMember[]> {
  const { data, error } = await externalSupabase
    .from("company_members")
    .select("*")
    .eq("company_id", companyId)
    .eq("active", true)
    .order("created_at", { ascending: true });
  return unwrap(data, error) as CompanyMember[];
}

export async function listInvitations(
  companyId: string,
): Promise<Invitation[]> {
  const { data, error } = await externalSupabase
    .from("invitations")
    .select("*")
    .eq("company_id", companyId)
    .eq("status", "pending")
    .order("created_at", { ascending: false });
  return unwrap(data, error) as Invitation[];
}

export async function inviteMember(
  companyId: string,
  email: string,
  role: AppRole,
) {
  const { error } = await externalSupabase.rpc("invite_member", {
    _company: companyId,
    _email: email,
    _role: role,
  });
  unwrap(null, error);
}

export async function revokeInvitation(invitationId: string) {
  const { error } = await externalSupabase.rpc("revoke_invitation", {
    _invitation: invitationId,
  });
  unwrap(null, error);
}

export async function updateMemberRole(
  companyId: string,
  userId: string,
  role: AppRole,
) {
  const { error } = await externalSupabase.rpc("update_member_role", {
    _company: companyId,
    _user: userId,
    _role: role,
  });
  unwrap(null, error);
}

export async function revokeMember(companyId: string, userId: string) {
  const { error } = await externalSupabase.rpc("revoke_member", {
    _company: companyId,
    _user: userId,
  });
  unwrap(null, error);
}

export async function setRolePreview(companyId: string, role: AppRole | null) {
  const { error } = await externalSupabase.rpc("set_role_preview", {
    _company: companyId,
    _role: role ?? "owner",
  });
  unwrap(null, error);
}

export async function seedDemoData(): Promise<string> {
  const { data, error } = await externalSupabase.rpc("seed_demo_data");
  return unwrap(data as string | null, error);
}

// ---------- raw materials ----------

export async function listMaterials(companyId: string): Promise<RawMaterial[]> {
  const { data, error } = await externalSupabase
    .from("raw_materials")
    .select("*")
    .eq("company_id", companyId)
    .order("name", { ascending: true });
  return unwrap(data, error) as RawMaterial[];
}

export async function listMaterialFinance(
  companyId: string,
): Promise<RawMaterialFinance[]> {
  const { data, error } = await externalSupabase
    .from("raw_material_finance")
    .select("*")
    .eq("company_id", companyId);
  return unwrap(data, error) as RawMaterialFinance[];
}

export async function createMaterial(
  companyId: string,
  name: string,
  unit: string,
  minStock: number,
) {
  const { error } = await externalSupabase.rpc("create_raw_material", {
    _company: companyId,
    _name: name,
    _unit: unit,
    _min_stock: minStock,
  });
  unwrap(null, error);
}

export async function updateMaterial(
  materialId: string,
  name: string,
  unit: string,
  minStock: number,
) {
  const { error } = await externalSupabase.rpc("update_raw_material", {
    _material: materialId,
    _name: name,
    _unit: unit,
    _min_stock: minStock,
  });
  unwrap(null, error);
}

export async function receiveMaterial(
  materialId: string,
  qty: number,
  unitCostPiastres: number,
  note: string,
) {
  const { error } = await externalSupabase.rpc("receive_material", {
    _material: materialId,
    _qty: qty,
    _unit_cost_piastres: unitCostPiastres,
    _note: note,
  });
  unwrap(null, error);
}

export async function issueMaterial(
  materialId: string,
  qty: number,
  reason: string,
) {
  const { error } = await externalSupabase.rpc("issue_material", {
    _material: materialId,
    _qty: qty,
    _reason: reason,
  });
  unwrap(null, error);
}

// ---------- products ----------

export async function listProducts(companyId: string): Promise<Product[]> {
  const { data, error } = await externalSupabase
    .from("products")
    .select("*")
    .eq("company_id", companyId)
    .order("name", { ascending: true });
  return unwrap(data, error) as Product[];
}

export async function listProductFinance(
  companyId: string,
): Promise<ProductFinance[]> {
  const { data, error } = await externalSupabase
    .from("product_finance")
    .select("*")
    .eq("company_id", companyId);
  return unwrap(data, error) as ProductFinance[];
}

export async function listRecipeItems(
  companyId: string,
): Promise<ProductRecipeItem[]> {
  const { data, error } = await externalSupabase
    .from("product_recipe_items")
    .select("*")
    .eq("company_id", companyId);
  return unwrap(data, error) as ProductRecipeItem[];
}

export type ProductInput = {
  name: string;
  labor: number;
  packaging: number;
  transport: number;
  other: number;
  price: number;
  recipe: { material_id: string; qty: number }[];
};

export async function createProduct(companyId: string, input: ProductInput) {
  const { error } = await externalSupabase.rpc("create_product", {
    _company: companyId,
    _name: input.name,
    _labor: input.labor,
    _packaging: input.packaging,
    _transport: input.transport,
    _other: input.other,
    _price: input.price,
    _recipe: input.recipe,
  });
  unwrap(null, error);
}

export async function updateProduct(productId: string, input: ProductInput) {
  const { error } = await externalSupabase.rpc("update_product", {
    _product: productId,
    _name: input.name,
    _labor: input.labor,
    _packaging: input.packaging,
    _transport: input.transport,
    _other: input.other,
    _price: input.price,
    _recipe: input.recipe,
  });
  unwrap(null, error);
}

// ---------- work orders ----------

export async function listWorkOrders(companyId: string): Promise<WorkOrder[]> {
  const { data, error } = await externalSupabase
    .from("work_orders")
    .select("*")
    .eq("company_id", companyId)
    .order("created_at", { ascending: false });
  return unwrap(data, error) as WorkOrder[];
}

export async function listWorkOrderCosts(
  companyId: string,
): Promise<WorkOrderCosts[]> {
  const { data, error } = await externalSupabase
    .from("work_order_costs")
    .select("*")
    .eq("company_id", companyId);
  return unwrap(data, error) as WorkOrderCosts[];
}

export async function createWorkOrder(
  companyId: string,
  productId: string,
  qty: number,
  dueDate: string | null,
  note: string,
  idempotencyKey: string,
) {
  const { error } = await externalSupabase.rpc("create_work_order", {
    _company: companyId,
    _product: productId,
    _qty: qty,
    _due: dueDate,
    _note: note,
    _idempotency_key: idempotencyKey,
  });
  unwrap(null, error);
}

export async function startWorkOrder(workOrderId: string) {
  const { error } = await externalSupabase.rpc("start_work_order", {
    _work_order: workOrderId,
  });
  unwrap(null, error);
}

export async function completeWorkOrder(workOrderId: string) {
  const { error } = await externalSupabase.rpc("complete_work_order", {
    _work_order: workOrderId,
  });
  unwrap(null, error);
}

// ---------- sales ----------

export async function listSales(companyId: string): Promise<Sale[]> {
  const { data, error } = await externalSupabase
    .from("sales")
    .select("*")
    .eq("company_id", companyId)
    .order("sale_date", { ascending: false })
    .order("sale_no", { ascending: false });
  return unwrap(data, error) as Sale[];
}

export async function recordSale(
  companyId: string,
  productId: string,
  qty: number,
  unitPricePiastres: number,
  customer: string,
  saleDate: string,
  idempotencyKey: string,
) {
  const { error } = await externalSupabase.rpc("record_sale", {
    _company: companyId,
    _product: productId,
    _qty: qty,
    _unit_price_piastres: unitPricePiastres,
    _customer: customer,
    _sale_date: saleDate,
    _idempotency_key: idempotencyKey,
  });
  unwrap(null, error);
}

// ---------- stock movements & audit ----------

export async function listMovements(
  companyId: string,
): Promise<StockMovement[]> {
  const { data, error } = await externalSupabase
    .from("stock_movements")
    .select("*")
    .eq("company_id", companyId)
    .order("created_at", { ascending: false })
    .limit(500);
  return unwrap(data, error) as StockMovement[];
}

export async function listMovementCosts(
  companyId: string,
): Promise<StockMovementCost[]> {
  const { data, error } = await externalSupabase
    .from("stock_movement_costs")
    .select("*")
    .eq("company_id", companyId);
  return unwrap(data, error) as StockMovementCost[];
}

export async function listAuditLogs(companyId: string): Promise<AuditLog[]> {
  const { data, error } = await externalSupabase
    .from("audit_logs")
    .select("*")
    .eq("company_id", companyId)
    .order("created_at", { ascending: false })
    .limit(500);
  return unwrap(data, error) as AuditLog[];
}

export type AuditActivity = Pick<
  AuditLog,
  "id" | "company_id" | "actor_email" | "action" | "entity" | "created_at"
>;
export async function listAuditorActivity(
  companyId: string,
): Promise<AuditActivity[]> {
  const { data, error } = await externalSupabase.rpc("auditor_activity", {
    _company: companyId,
  });
  if (error) throw safeError(error);
  if (
    !Array.isArray(data) ||
    data.some(
      (row) =>
        !row ||
        row.company_id !== companyId ||
        !Number.isSafeInteger(row.id) ||
        (row.actor_email !== null && typeof row.actor_email !== "string") ||
        typeof row.action !== "string" ||
        typeof row.entity !== "string" ||
        typeof row.created_at !== "string",
    )
  ) {
    throw new Error("تعذّر تحميل سجل التدقيق");
  }
  return data.map(
    ({ id, company_id, actor_email, action, entity, created_at }) => ({
      id,
      company_id,
      actor_email,
      action,
      entity,
      created_at,
    }),
  );
}
