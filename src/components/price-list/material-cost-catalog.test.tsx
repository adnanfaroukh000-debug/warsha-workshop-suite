import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MaterialCostCatalog } from "./material-cost-catalog";
import {
  listCostMaterials,
  deleteCostMaterial,
  saveCostMaterial,
} from "@/lib/piece-cost-api";
const state = vi.hoisted(() => ({ role: "owner", status: "ready", user: "u" }));
vi.mock("@/lib/session", () => ({
  useSession: () => ({
    status: state.status,
    effectiveRole: state.role,
    current: { company_id: "c" },
    user: { id: state.user, email_confirmed_at: "2026-11-15" },
  }),
  permissions: (r: string) => ({
    seeFinance: ["owner", "accountant"].includes(r),
  }),
}));
vi.mock("@/lib/piece-cost-api", async (original) => ({
  ...(await original<object>()),
  listCostMaterials: vi.fn(),
  deleteCostMaterial: vi.fn(),
  saveCostMaterial: vi.fn(),
}));
const material = {
  company_id: "c",
  id: "m",
  name: "خامة اختبار",
  unit: "kg" as const,
  price_piastres: 10000,
  version: 2,
  referenced: false,
  updated_at: "2026-11-15",
};
beforeEach(() => {
  vi.clearAllMocks();
  state.role = "owner";
  state.status = "ready";
  state.user = "u";
  vi.mocked(listCostMaterials).mockResolvedValue([material]);
  vi.mocked(deleteCostMaterial).mockResolvedValue();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
function view() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MaterialCostCatalog companyId="c" />
    </QueryClientProvider>,
  );
  return client;
}
async function open() {
  fireEvent.click(
    await screen.findByRole("button", { name: "حذف خامة اختبار" }),
  );
}
it("cancel names exact row and preserves open new-material draft", async () => {
  view();
  await screen.findByText("خامة اختبار");
  fireEvent.click(screen.getByRole("button", { name: "خامة جديدة" }));
  fireEvent.change(screen.getByLabelText("اسم الخامة"), {
    target: { value: "مسودة باقية" },
  });
  await open();
  expect(screen.getByRole("alertdialog")).toHaveTextContent("خامة اختبار");
  fireEvent.click(screen.getByRole("button", { name: "إلغاء", hidden: false }));
  expect(deleteCostMaterial).not.toHaveBeenCalled();
  expect(screen.getByLabelText("اسم الخامة")).toHaveValue("مسودة باقية");
});
it("confirmed delete removes only selected row, preserves draft and never repeats after refresh failure", async () => {
  const client = view();
  await screen.findByText("خامة اختبار");
  fireEvent.click(screen.getByRole("button", { name: "خامة جديدة" }));
  fireEvent.change(screen.getByLabelText("اسم الخامة"), {
    target: { value: "مسودة" },
  });
  vi.spyOn(client, "invalidateQueries").mockRejectedValue(new Error("offline"));
  await open();
  fireEvent.click(screen.getByRole("button", { name: "حذف" }));
  await waitFor(() =>
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
  );
  expect(client.getQueryData(["piece-costing", "c", "materials"])).toEqual([]);
  expect(screen.getByLabelText("اسم الخامة")).toHaveValue("مسودة");
  expect(screen.getByRole("status")).toHaveTextContent("دون تكرار الحذف");
  expect(deleteCostMaterial).toHaveBeenCalledExactlyOnceWith("c", "m", 2);
});
it("conflict preserves selected row and blocks repeated deletion", async () => {
  view();
  vi.mocked(deleteCostMaterial).mockRejectedValue(
    Object.assign(new Error("تغيرت الخامة"), { code: "CONFLICT" }),
  );
  await open();
  fireEvent.click(screen.getByRole("button", { name: "حذف" }));
  await screen.findByRole("alert");
  expect(screen.getByRole("button", { name: "حذف" })).toBeDisabled();
  expect(screen.getByRole("alertdialog")).toBeInTheDocument();
});
it("referenced historical material disables deletion", async () => {
  vi.mocked(listCostMaterials).mockResolvedValue([
    { ...material, referenced: true },
  ]);
  view();
  expect(
    await screen.findByRole("button", { name: "حذف خامة اختبار" }),
  ).toBeDisabled();
});
it.each(["warehouse", "factory"])(
  "%s cannot see delete action",
  async (role) => {
    state.role = role;
    view();
    await screen.findByText("خامة اختبار");
    expect(
      screen.queryByRole("button", { name: "حذف خامة اختبار" }),
    ).not.toBeInTheDocument();
  },
);
it("pending prevents double deletion and cancellation", async () => {
  view();
  let resolve: (() => void) | undefined;
  vi.mocked(deleteCostMaterial).mockImplementation(
    () =>
      new Promise<void>((r) => {
        resolve = r;
      }),
  );
  await open();
  const button = screen.getByRole("button", { name: "حذف" });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(deleteCostMaterial).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "إلغاء" })).toBeDisabled();
  resolve?.();
  await waitFor(() =>
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
  );
});
it("accountant is allowed; failed delete keeps the row and allows an explicit retry", async () => {
  state.role = "accountant";
  const client = view();
  vi.mocked(deleteCostMaterial).mockRejectedValueOnce(
    Object.assign(new Error("رفض الحذف"), { code: "FORBIDDEN" }),
  );
  await open();
  fireEvent.click(screen.getByRole("button", { name: "حذف" }));
  await screen.findByRole("alert");
  expect(client.getQueryData(["piece-costing", "c", "materials"])).toEqual([
    material,
  ]);
  expect(screen.getByRole("button", { name: "حذف" })).not.toBeDisabled();
  vi.mocked(listCostMaterials).mockResolvedValue([]);
  fireEvent.click(screen.getByRole("button", { name: "حذف" }));
  await waitFor(() =>
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
  );
});
it("unverified session cannot see deletion", async () => {
  state.status = "needs_verification";
  view();
  await screen.findByText("خامة اختبار");
  expect(
    screen.queryByRole("button", { name: "حذف خامة اختبار" }),
  ).not.toBeInTheDocument();
});
it("selected saved material deletes only its captured ID/version and original name, cancellation keeps edits", async () => {
  const other = { ...material, id: "other", name: "خامة أخرى" };
  vi.mocked(listCostMaterials).mockResolvedValue([material, other]);
  const client = view();
  expect(
    screen.queryByRole("button", { name: "مسح الخامة" }),
  ).not.toBeInTheDocument();
  fireEvent.click(
    await screen.findByRole("button", { name: "تعديل خامة اختبار" }),
  );
  fireEvent.change(screen.getByLabelText("اسم الخامة"), {
    target: { value: "اسم مسودة غير محفوظ" },
  });
  fireEvent.click(screen.getByRole("button", { name: "مسح الخامة" }));
  expect(screen.getByRole("alertdialog")).toHaveTextContent("خامة اختبار");
  expect(screen.getByRole("alertdialog")).not.toHaveTextContent(
    "اسم مسودة غير محفوظ",
  );
  fireEvent.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "إلغاء",
    }),
  );
  expect(deleteCostMaterial).not.toHaveBeenCalled();
  expect(screen.getByLabelText("اسم الخامة")).toHaveValue(
    "اسم مسودة غير محفوظ",
  );
  fireEvent.click(screen.getByRole("button", { name: "مسح الخامة" }));
  vi.spyOn(client, "invalidateQueries").mockResolvedValue();
  fireEvent.click(screen.getByRole("button", { name: "حذف" }));
  await waitFor(() =>
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
  );
  expect(deleteCostMaterial).toHaveBeenCalledExactlyOnceWith("c", "m", 2);
  expect(client.getQueryData(["piece-costing", "c", "materials"])).toEqual([
    other,
  ]);
  expect(screen.queryByLabelText("اسم الخامة")).not.toBeInTheDocument();
});
it("unsaved new draft has no saved-material deletion action", async () => {
  view();
  await screen.findByText("خامة اختبار");
  fireEvent.click(screen.getByRole("button", { name: "خامة جديدة" }));
  expect(
    screen.queryByRole("button", { name: "مسح الخامة" }),
  ).not.toBeInTheDocument();
  expect(deleteCostMaterial).not.toHaveBeenCalled();
});
it("identity switch cancels captured confirmation", async () => {
  const client = new QueryClient();
  const ui = () => (
    <QueryClientProvider client={client}>
      <MaterialCostCatalog companyId="c" />
    </QueryClientProvider>
  );
  const rendered = render(ui());
  await open();
  state.user = "different";
  rendered.rerender(ui());
  await waitFor(() =>
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
  );
  expect(deleteCostMaterial).not.toHaveBeenCalled();
});
it("clears only a new draft locally, preserving UUID, saved rows and search with no write RPC", async () => {
  const originalScroll = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const uuid = vi.spyOn(crypto, "randomUUID");
  const client = view();
  await screen.findByText("خامة اختبار");
  fireEvent.change(screen.getByLabelText("بحث بالخامات"), {
    target: { value: "اختبار" },
  });
  fireEvent.click(screen.getByRole("button", { name: "خامة جديدة" }));
  fireEvent.change(screen.getByLabelText("اسم الخامة"), {
    target: { value: "مسودة" },
  });
  fireEvent.change(screen.getByLabelText("سعر الوحدة ج.م"), {
    target: { value: "125.50" },
  });
  fireEvent.click(screen.getByRole("combobox", { name: "وحدة الخامة" }));
  fireEvent.click(await screen.findByRole("option", { name: "كجم" }));
  const reads = vi.mocked(listCostMaterials).mock.calls.length;
  const button = screen.getByRole("button", { name: "مسح الخانات" });
  expect(button).toHaveAttribute("type", "button");
  fireEvent.click(button);
  expect(screen.getByLabelText("اسم الخامة")).toHaveValue("");
  expect(screen.getByLabelText("سعر الوحدة ج.م")).toHaveValue("");
  expect(
    screen.getByRole("combobox", { name: "وحدة الخامة" }),
  ).toHaveTextContent("قطعة");
  expect(screen.getByLabelText("بحث بالخامات")).toHaveValue("اختبار");
  expect(client.getQueryData(["piece-costing", "c", "materials"])).toEqual([
    material,
  ]);
  expect(uuid).toHaveBeenCalledTimes(1);
  expect(listCostMaterials).toHaveBeenCalledTimes(reads);
  expect(saveCostMaterial).not.toHaveBeenCalled();
  expect(deleteCostMaterial).not.toHaveBeenCalled();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  HTMLElement.prototype.scrollIntoView = originalScroll;
});
it("review fix: Refresh with a dirty saved-material draft asks first and keeps the draft on Continue", async () => {
  view();
  fireEvent.click(
    await screen.findByRole("button", { name: "تعديل خامة اختبار" }),
  );
  fireEvent.change(screen.getByLabelText("اسم الخامة"), {
    target: { value: "اسم معدّل" },
  });
  const calls = vi.mocked(listCostMaterials).mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: "تحديث" }));
  expect(screen.getByText("لديك تعديلات غير محفوظة")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "متابعة التحرير" }));
  expect(screen.getByLabelText("اسم الخامة")).toHaveValue("اسم معدّل");
  expect(vi.mocked(listCostMaterials).mock.calls.length).toBe(calls);
  fireEvent.click(screen.getByRole("button", { name: "تحديث" }));
  fireEvent.click(screen.getByRole("button", { name: "تجاهل التعديلات" }));
  await waitFor(() =>
    expect(vi.mocked(listCostMaterials).mock.calls.length).toBe(calls + 1),
  );
  expect(screen.queryByLabelText("اسم الخامة")).toBeNull();
  expect(saveCostMaterial).not.toHaveBeenCalled();
});
it("Phase C: supplier link uses the extended save only when changed; unchanged edits keep the legacy writer", async () => {
  vi.mocked(listCostMaterials).mockResolvedValue([
    { ...material, supplier_key: "jotun" },
  ]);
  vi.mocked(saveCostMaterial).mockImplementation(
    async (_c, id, name, unit, price, version, supplier) => ({
      ...material,
      id,
      name,
      unit,
      price_piastres: price,
      version: version + 1,
      supplier_key: supplier === undefined ? "jotun" : supplier,
    }),
  );
  view();
  fireEvent.click(
    await screen.findByRole("button", { name: "تعديل خامة اختبار" }),
  );
  expect(screen.getByLabelText("المورد (اختياري)")).toHaveValue("jotun");
  fireEvent.change(screen.getByLabelText("سعر الوحدة ج.م"), {
    target: { value: "120" },
  });
  fireEvent.click(screen.getByRole("button", { name: "حفظ الخامة" }));
  await waitFor(() =>
    expect(saveCostMaterial).toHaveBeenCalledWith(
      "c",
      "m",
      "خامة اختبار",
      "kg",
      12000,
      2,
      undefined,
    ),
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "تعديل خامة اختبار" }),
  );
  fireEvent.change(screen.getByLabelText("المورد (اختياري)"), {
    target: { value: "none" },
  });
  fireEvent.click(screen.getByRole("button", { name: "حفظ الخامة" }));
  await waitFor(() =>
    expect(saveCostMaterial).toHaveBeenLastCalledWith(
      "c",
      "m",
      "خامة اختبار",
      "kg",
      expect.any(Number),
      expect.any(Number),
      null,
    ),
  );
});
