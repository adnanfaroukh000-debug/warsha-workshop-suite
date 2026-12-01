import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PieceCostEditor } from "./piece-cost-editor";
import { MaterialCostCatalog } from "./material-cost-catalog";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  listCostMaterials,
  saveCostMaterial,
  savePieceRecipe,
  type CostMaterial,
  type PieceRecipe,
} from "@/lib/piece-cost-api";
import { emptyCostExpenses } from "@/lib/costing";
vi.mock("@/lib/session", () => ({
  useSession: () => ({
    status: "ready",
    current: { company_id: "a" },
    user: { id: "fixture", email_confirmed_at: "2026-11-15" },
    effectiveRole: "owner",
  }),
  permissions: () => ({ seeFinance: true }),
}));
vi.mock("@/lib/piece-cost-api", async (original) => ({
  ...(await original<typeof import("@/lib/piece-cost-api")>()),
  listCostMaterials: vi.fn(),
  saveCostMaterial: vi.fn(),
  savePieceRecipe: vi.fn(),
}));
const material: CostMaterial = {
  company_id: "a",
  id: "m",
  name: "wood",
  unit: "m2",
  price_piastres: 12550,
  version: 1,
  updated_at: "today",
  referenced: true,
};
const recipe: PieceRecipe = {
  company_id: "a",
  item_key: 1,
  version: 2,
  lines: [
    {
      material_id: "m",
      material_name: "wood",
      material_version: 1,
      unit: "m2",
      quantity_micros: 1250000,
      price_piastres: 12550,
    },
  ],
  expenses: { ...emptyCostExpenses(), labor: 100 },
  snapshot_total_piastres: 15788,
  current_total_piastres: 15788,
  materials_changed: false,
  updated_at: "today",
};
function editor(readOnly = false) {
  return render(
    <PieceCostEditor
      companyId="a"
      itemKey={1}
      name="Concertina Wall"
      sellingPrice={0}
      materials={[material]}
      recipe={recipe}
      readOnly={readOnly}
      onClose={vi.fn()}
      onSaved={async () => {}}
      onRefresh={async () => {}}
    />,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(listCostMaterials).mockResolvedValue([material]);
});
afterEach(cleanup);
describe("piece details and material prices", () => {
  it("blocks saved recipe replay when post-commit refresh fails", async () => {
    vi.mocked(savePieceRecipe).mockResolvedValue({ ...recipe, version: 3 });
    render(
      <PieceCostEditor
        companyId="a"
        itemKey={1}
        name="piece"
        sellingPrice={76200}
        materials={[material]}
        recipe={recipe}
        onClose={vi.fn()}
        onSaved={async () => {
          throw new Error("read failed");
        }}
        onRefresh={async () => {
          throw new Error("read failed");
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "حفظ تفاصيل التكلفة" }));
    await screen.findByText(
      "تم حفظ التفاصيل، لكن تعذّر تحديث القائمة؛ حدّث التفاصيل دون تكرار الحفظ.",
    );
    expect(
      screen.getByRole("button", { name: "حفظ تفاصيل التكلفة" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "تحديث التفاصيل" }));
    await screen.findByText(
      "تعذّر تحديث التفاصيل؛ احتفظنا بالتعديلات، حاول مرة أخرى.",
    );
    expect(screen.getByRole("textbox", { name: "كمية الخامة 1" })).toHaveValue(
      "1.25",
    );
    expect(savePieceRecipe).toHaveBeenCalledTimes(1);
  });
  it("blocks recipe saves on failed backing reads without losing draft", () => {
    render(
      <PieceCostEditor
        companyId="a"
        itemKey={1}
        name="piece"
        sellingPrice={76200}
        materials={[material]}
        recipe={recipe}
        dataUnavailable
        onClose={vi.fn()}
        onSaved={async () => {}}
        onRefresh={async () => {}}
      />,
    );
    expect(
      screen.getByRole("button", { name: "حفظ تفاصيل التكلفة" }),
    ).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "كمية الخامة 1" })).toHaveValue(
      "1.25",
    );
    expect(savePieceRecipe).not.toHaveBeenCalled();
  });
  it("reports committed material save separately from failed recalculation", async () => {
    vi.mocked(saveCostMaterial).mockResolvedValue({
      ...material,
      price_piastres: 0,
      version: 2,
    });
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <MaterialCostCatalog companyId="a" />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "تعديل wood" }));
    fireEvent.change(screen.getByRole("textbox", { name: "سعر الوحدة ج.م" }), {
      target: { value: "0" },
    });
    vi.mocked(listCostMaterials).mockRejectedValue(new Error("read failed"));
    fireEvent.click(screen.getByRole("button", { name: "حفظ الخامة" }));
    await screen.findByText(
      "تم حفظ الخامة، لكن تعذّر تحديث الحسابات؛ أعد التحميل دون تكرار الحفظ.",
    );
    expect(saveCostMaterial).toHaveBeenCalledTimes(1);
  });
  it("retains material draft after conflict and unsuccessful reload", async () => {
    vi.mocked(saveCostMaterial).mockRejectedValue(
      Object.assign(new Error("conflict"), { code: "CONFLICT" }),
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <MaterialCostCatalog companyId="a" />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "تعديل wood" }));
    fireEvent.click(screen.getByRole("button", { name: "حفظ الخامة" }));
    await screen.findByRole("alert");
    vi.mocked(listCostMaterials).mockRejectedValueOnce(
      new Error("read failed"),
    );
    fireEvent.click(screen.getByRole("button", { name: "تحديث" }));
    await screen.findByText(/تعذّر تحميل دليل الخامات/);
    act(() =>
      client.setQueryData(["piece-costing", "a", "materials"], [material]),
    );
    expect(
      await screen.findByRole("button", { name: "حفظ الخامة" }),
    ).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "اسم الخامة" })).toHaveValue(
      "wood",
    );
  });
  it("keeps missing details distinct from a saved explicit zero cost", () => {
    const props = {
      companyId: "a",
      itemKey: 1,
      name: "Concertina Wall",
      sellingPrice: 76200,
      materials: [],
      onClose: vi.fn(),
      onSaved: async () => {},
      onRefresh: async () => {},
    };
    const view = render(<PieceCostEditor {...props} />);
    expect(screen.getByText("لم تُحسب بعد")).toBeInTheDocument();
    expect(screen.queryByText("0 ج.م")).not.toBeInTheDocument();
    view.rerender(
      <PieceCostEditor
        {...props}
        recipe={{
          ...recipe,
          lines: [],
          expenses: emptyCostExpenses(),
          snapshot_total_piastres: 0,
          current_total_piastres: 0,
        }}
      />,
    );
    expect(screen.queryByText("لم تُحسب بعد")).not.toBeInTheDocument();
    expect(screen.getAllByText("0 ج.م").length).toBeGreaterThan(0);
  });
  it("saves fixed point decimals with material and detail versions, not selling price", async () => {
    vi.mocked(savePieceRecipe).mockResolvedValue({
      ...recipe,
      version: 3,
      snapshot_total_piastres: 6425,
    });
    editor();
    fireEvent.change(screen.getByRole("textbox", { name: "كمية الخامة 1" }), {
      target: { value: "0.5" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "المصنعية" }), {
      target: { value: "1.50" },
    });
    fireEvent.click(screen.getByRole("button", { name: "حفظ تفاصيل التكلفة" }));
    await waitFor(() =>
      expect(savePieceRecipe).toHaveBeenCalledWith(
        "a",
        1,
        2,
        [
          {
            material_id: "m",
            unit: "m2",
            material_version: 1,
            quantity_micros: 500000,
            price_piastres: 12550,
          },
        ],
        { ...emptyCostExpenses(), labor: 150 },
      ),
    );
  });
  it.each(["0", "-1", "1.0000001"])("rejects recipe quantity %s", (value) => {
    editor();
    fireEvent.change(screen.getByRole("textbox", { name: "كمية الخامة 1" }), {
      target: { value },
    });
    expect(
      screen.getByRole("button", { name: "حفظ تفاصيل التكلفة" }),
    ).toBeDisabled();
    expect(savePieceRecipe).not.toHaveBeenCalled();
  });
  it("keeps failed drafts and forces refresh after conflict", async () => {
    vi.mocked(savePieceRecipe).mockRejectedValue(
      Object.assign(new Error("تغيرت الخامة"), { code: "CONFLICT" }),
    );
    editor();
    fireEvent.click(screen.getByRole("button", { name: "حفظ تفاصيل التكلفة" }));
    await screen.findByRole("alert");
    expect(screen.getByRole("textbox", { name: "كمية الخامة 1" })).toHaveValue(
      "1.25",
    );
    expect(
      screen.getByRole("button", { name: "حفظ تفاصيل التكلفة" }),
    ).toBeDisabled();
  });
  it("demo never submits a recipe", () => {
    editor(true);
    expect(
      screen.queryByRole("button", { name: "حفظ تفاصيل التكلفة" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "المصنعية" })).toBeDisabled();
  });
  it("catalog preserves unit and saves explicit price/version", async () => {
    vi.mocked(saveCostMaterial).mockResolvedValue({
      ...material,
      price_piastres: 0,
      version: 2,
    });
    render(
      <StrictMode>
        <QueryClientProvider client={new QueryClient()}>
          <MaterialCostCatalog companyId="a" />
        </QueryClientProvider>
      </StrictMode>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "تعديل wood" }));
    expect(
      screen.getByRole("combobox", { name: "وحدة الخامة" }),
    ).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: "سعر الوحدة ج.م" }), {
      target: { value: "0" },
    });
    fireEvent.click(screen.getByRole("button", { name: "حفظ الخامة" }));
    await waitFor(() =>
      expect(saveCostMaterial).toHaveBeenCalledWith(
        "a",
        "m",
        "wood",
        "m2",
        0,
        1,
        undefined,
      ),
    );
    expect(
      await screen.findByText("تم حفظ الخامة وتحديث حسابات القطع"),
    ).toBeInTheDocument();
  });
});
