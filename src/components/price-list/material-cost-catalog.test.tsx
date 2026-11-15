import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MaterialCostCatalog } from "./material-cost-catalog";
import { listCostMaterials, deleteCostMaterial } from "@/lib/piece-cost-api";
const state = vi.hoisted(() => ({ role: "owner", status: "ready" }));
vi.mock("@/lib/session", () => ({ useSession: () => ({ status: state.status, effectiveRole: state.role, current: { company_id: "c" }, user: { id: "u", email_confirmed_at: "2026-11-15" } }), permissions: (r: string) => ({ seeFinance: ["owner", "accountant"].includes(r) }) }));
vi.mock("@/lib/piece-cost-api", async original => ({ ...await original<object>(), listCostMaterials: vi.fn(), deleteCostMaterial: vi.fn() }));
const material = { company_id: "c", id: "m", name: "خامة اختبار", unit: "kg" as const, price_piastres: 10000, version: 2, referenced: false, updated_at: "2026-11-15" };
beforeEach(() => { vi.clearAllMocks(); state.role = "owner"; state.status = "ready"; vi.mocked(listCostMaterials).mockResolvedValue([material]); vi.mocked(deleteCostMaterial).mockResolvedValue(); });
afterEach(cleanup);
function view() { const client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); render(<QueryClientProvider client={client}><MaterialCostCatalog companyId="c" /></QueryClientProvider>); return client; }
async function open() { fireEvent.click(await screen.findByRole("button", { name: "حذف خامة اختبار" })); }
it("cancel names exact row and preserves open new-material draft", async () => {
  view(); await screen.findByText("خامة اختبار"); fireEvent.click(screen.getByRole("button", { name: "خامة جديدة" }));
  fireEvent.change(screen.getByLabelText("اسم الخامة"), { target: { value: "مسودة باقية" } });
  await open(); expect(screen.getByRole("alertdialog")).toHaveTextContent("خامة اختبار");
  fireEvent.click(screen.getByRole("button", { name: "إلغاء", hidden: false }));
  expect(deleteCostMaterial).not.toHaveBeenCalled(); expect(screen.getByLabelText("اسم الخامة")).toHaveValue("مسودة باقية");
});
it("confirmed delete removes only selected row, preserves draft and never repeats after refresh failure", async () => {
  const client = view(); await screen.findByText("خامة اختبار");
  fireEvent.click(screen.getByRole("button", { name: "خامة جديدة" })); fireEvent.change(screen.getByLabelText("اسم الخامة"), { target: { value: "مسودة" } });
  vi.spyOn(client, "invalidateQueries").mockRejectedValue(new Error("offline"));
  await open(); fireEvent.click(screen.getByRole("button", { name: "حذف" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  expect(client.getQueryData(["piece-costing", "c", "materials"])).toEqual([]);
  expect(screen.getByLabelText("اسم الخامة")).toHaveValue("مسودة"); expect(screen.getByRole("status")).toHaveTextContent("دون تكرار الحذف");
  expect(deleteCostMaterial).toHaveBeenCalledExactlyOnceWith("c", "m", 2);
});
it("conflict preserves selected row and blocks repeated deletion", async () => {
  view(); vi.mocked(deleteCostMaterial).mockRejectedValue(Object.assign(new Error("تغيرت الخامة"), { code: "CONFLICT" }));
  await open(); fireEvent.click(screen.getByRole("button", { name: "حذف" }));
  await screen.findByRole("alert"); expect(screen.getByRole("button", { name: "حذف" })).toBeDisabled(); expect(screen.getByRole("alertdialog")).toBeInTheDocument();
});
it("referenced historical material disables deletion", async () => {
  vi.mocked(listCostMaterials).mockResolvedValue([{ ...material, referenced: true }]); view(); expect(await screen.findByRole("button", { name: "حذف خامة اختبار" })).toBeDisabled();
});
it.each(["warehouse", "factory"])("%s cannot see delete action", async role => { state.role = role; view(); await screen.findByText("خامة اختبار"); expect(screen.queryByRole("button", { name: "حذف خامة اختبار" })).not.toBeInTheDocument(); });
it("pending prevents double deletion and cancellation", async () => {
  view(); let resolve: (() => void) | undefined;
  vi.mocked(deleteCostMaterial).mockImplementation(() => new Promise<void>(r => { resolve = r; }));
  await open(); const button = screen.getByRole("button", { name: "حذف" }); fireEvent.click(button); fireEvent.click(button);
  expect(deleteCostMaterial).toHaveBeenCalledTimes(1); expect(screen.getByRole("button", { name: "إلغاء" })).toBeDisabled(); resolve?.();
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
});
it("accountant is allowed; failed delete keeps the row and allows an explicit retry", async () => {
  state.role = "accountant"; const client = view();
  vi.mocked(deleteCostMaterial).mockRejectedValueOnce(Object.assign(new Error("رفض الحذف"), { code: "FORBIDDEN" }));
  await open(); fireEvent.click(screen.getByRole("button", { name: "حذف" })); await screen.findByRole("alert");
  expect(client.getQueryData(["piece-costing", "c", "materials"])).toEqual([material]);
  expect(screen.getByRole("button", { name: "حذف" })).not.toBeDisabled();
  vi.mocked(listCostMaterials).mockResolvedValue([]);
  fireEvent.click(screen.getByRole("button", { name: "حذف" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
});
it("unverified session cannot see deletion", async () => {
  state.status = "needs_verification"; view(); await screen.findByText("خامة اختبار");
  expect(screen.queryByRole("button", { name: "حذف خامة اختبار" })).not.toBeInTheDocument();
});