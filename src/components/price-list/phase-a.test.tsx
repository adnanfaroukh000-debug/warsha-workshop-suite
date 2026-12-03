import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PieceCostEditor } from "./piece-cost-editor";
import { PriceListTable } from "./price-list-table";
import { emptyCostExpenses } from "@/lib/costing";
import {
  savePieceRecipe,
  listPieceRecipes,
  type CostMaterial,
  type PieceRecipe,
} from "@/lib/piece-cost-api";
import { listPriceOverrides } from "@/lib/price-list-api";
import { readPdfCatalog } from "@/lib/pdf-import/catalog";

vi.mock("@/lib/session", () => ({
  useSession: () => ({ status: "ready" }),
  permissions: () => ({ seeFinance: true }),
}));
vi.mock("./pdf-importer", () => ({ PdfImporter: () => null }));
vi.mock("@/lib/pdf-import/catalog", () => ({
  pdfCatalogKey: (c: string) => ["pdf", c],
  readPdfCatalog: vi.fn(),
}));
vi.mock("@/lib/price-list-api", () => ({
  listPriceOverrides: vi.fn(),
  saveListPrice: vi.fn(),
}));
vi.mock("@/lib/piece-cost-api", async (o) => ({
  ...(await o<typeof import("@/lib/piece-cost-api")>()),
  listCostMaterials: vi.fn(async () => [mat]),
  listPieceRecipes: vi.fn(async () => []),
  savePieceRecipe: vi.fn(),
}));

const mat: CostMaterial = {
  company_id: "a",
  id: "m",
  name: "MDF",
  unit: "m2",
  price_piastres: 10_000,
  version: 5,
  updated_at: "t",
  referenced: true,
};
const source: PieceRecipe = {
  company_id: "a",
  item_key: 2,
  version: 3,
  lines: [
    {
      material_id: "m",
      material_version: 2,
      unit: "m2",
      quantity_micros: 1_500_000,
      material_name: "MDF",
    },
  ],
  expenses: { ...emptyCostExpenses(), labor: 5_000 },
  snapshot_total_piastres: 1,
  current_total_piastres: 20_000,
  materials_changed: true,
  updated_at: "t",
};
function editor(props: Partial<Parameters<typeof PieceCostEditor>[0]> = {}) {
  const onClose = vi.fn();
  render(
    <PieceCostEditor
      companyId="a"
      itemKey={1}
      name="Target"
      sellingPrice={null}
      materials={[mat]}
      onClose={onClose}
      onSaved={async () => {}}
      onRefresh={async () => {}}
      {...props}
    />,
  );
  return onClose;
}
Element.prototype.scrollIntoView ??= () => {};
Element.prototype.hasPointerCapture ??= () => false;
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("unsaved draft protection", () => {
  it("clean editor closes without prompt; missing selling price is not shown as 0", () => {
    const onClose = editor();
    expect(screen.getByText("لم يُحدد سعر بيع")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "إلغاء" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("dirty Cancel/Escape asks; continue keeps draft, discard closes", () => {
    const onClose = editor();
    fireEvent.change(screen.getByLabelText("المصنعية"), {
      target: { value: "40" },
    });
    fireEvent.keyDown(screen.getByLabelText("المصنعية"), { key: "Escape" });
    expect(screen.getByText("لديك تعديلات غير محفوظة")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "متابعة التحرير" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText("المصنعية")).toHaveValue("40");
    fireEvent.click(screen.getByRole("button", { name: "إلغاء" }));
    fireEvent.click(screen.getByRole("button", { name: "تجاهل التعديلات" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("failed save from the prompt keeps the dialog and draft, with a single write", async () => {
    vi.mocked(savePieceRecipe).mockRejectedValue(new Error("تعذّر الحفظ"));
    const onClose = editor();
    fireEvent.change(screen.getByLabelText("المصنعية"), {
      target: { value: "40" },
    });
    fireEvent.click(screen.getByRole("button", { name: "إلغاء" }));
    fireEvent.click(screen.getByRole("button", { name: "حفظ" }));
    await screen.findByText("تعذّر الحفظ");
    expect(onClose).not.toHaveBeenCalled();
    expect(savePieceRecipe).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("المصنعية")).toHaveValue("40");
  });
});

describe("copy recipe from a similar piece", () => {
  it("honest empty state when no saved recipes exist", () => {
    editor();
    expect(
      screen.getByText(/لا توجد تفاصيل تكلفة محفوظة لقطع أخرى/),
    ).toBeInTheDocument();
  });
  it("copies rebased lines/expenses into the draft only, then saves with target version and current material version", async () => {
    vi.mocked(savePieceRecipe).mockImplementation(
      async (_c, key, _v, lines, expenses) => ({
        ...source,
        item_key: key,
        lines,
        expenses,
        snapshot_total_piastres: 20_000,
        version: 1,
      }),
    );
    editor({ copySources: [{ key: 2, name: "Source", recipe: source }] });
    expect(savePieceRecipe).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /نسخ إلى المسودة/ })); // disabled until chosen
    expect(screen.queryByText(/نُسخت تفاصيل/)).toBeNull();
    fireEvent.click(
      screen.getByRole("combobox", { name: "القطعة المصدر للنسخ" }),
    );
    fireEvent.click(await screen.findByRole("option", { name: "Source" }));
    fireEvent.click(screen.getByRole("button", { name: /نسخ إلى المسودة/ }));
    expect(await screen.findByText(/نُسخت تفاصيل/)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "كمية الخامة 1" })).toHaveValue(
      "1.5",
    );
    expect(screen.getByLabelText("المصنعية")).toHaveValue("50");
    expect(savePieceRecipe).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "حفظ تفاصيل التكلفة" }));
    await waitFor(() =>
      expect(savePieceRecipe).toHaveBeenCalledWith(
        "a",
        1,
        0,
        [
          expect.objectContaining({
            material_id: "m",
            material_version: 5,
            quantity_micros: 1_500_000,
          }),
        ],
        expect.objectContaining({ labor: 5_000 }),
      ),
    );
  });
  it("asks before replacing an edited draft", async () => {
    editor({ copySources: [{ key: 2, name: "Source", recipe: source }] });
    fireEvent.change(screen.getByLabelText("المصنعية"), {
      target: { value: "9" },
    });
    fireEvent.click(
      screen.getByRole("combobox", { name: "القطعة المصدر للنسخ" }),
    );
    fireEvent.click(await screen.findByRole("option", { name: "Source" }));
    fireEvent.click(screen.getByRole("button", { name: /نسخ إلى المسودة/ }));
    fireEvent.click(
      screen.getByRole("button", { name: "إبقاء المسودة الحالية" }),
    );
    expect(screen.getByLabelText("المصنعية")).toHaveValue("9");
  });
});

describe("dimension helper fills only the draft quantity", () => {
  it("uses computed m² quantity without saving", () => {
    editor({ recipe: { ...source, item_key: 1, company_id: "a" } });
    fireEvent.click(
      screen.getByRole("button", { name: /حساب الكمية من المقاسات/ }),
    );
    fireEvent.change(screen.getByLabelText("الطول الجزء"), {
      target: { value: "120" },
    });
    fireEvent.change(screen.getByLabelText("العرض الجزء"), {
      target: { value: "45" },
    });
    fireEvent.change(screen.getByLabelText("عدد الأجزاء في القطعة الواحدة"), {
      target: { value: "2" },
    });
    fireEvent.change(screen.getByLabelText("هالك مضاف إلى الكمية الأساسية ٪"), {
      target: { value: "10" },
    });
    fireEvent.click(screen.getByRole("button", { name: "استخدام الكمية" }));
    expect(screen.getByRole("textbox", { name: "كمية الخامة 1" })).toHaveValue(
      "1.188",
    );
    expect(savePieceRecipe).not.toHaveBeenCalled();
  });
});

describe("filters and mobile parity", () => {
  const pieces = [
    { key: 1, name: "Alpha" },
    { key: 2, name: "Beta" },
    { key: 27, name: "Custom" },
  ];
  beforeEach(() => {
    vi.mocked(readPdfCatalog).mockResolvedValue({
      pieces,
      declared: [
        {
          item_key: 27,
          version: 1,
          cost_piastres: 0,
          filename: "f.pdf",
          source_page: 1,
          created_at: "t",
        },
      ],
      batches: [],
    });
    vi.mocked(listPriceOverrides).mockResolvedValue([
      {
        company_id: "a",
        item_key: 1,
        price_piastres: 0,
        version: 1,
        updated_at: "t",
        updated_by: "u",
      },
    ]);
    vi.mocked(listPieceRecipes).mockResolvedValue([{ ...source, item_key: 2 }]);
  });
  function table(width: number, filter?: "missing" | "changed") {
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: width,
    });
    return render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <PriceListTable
          companyId="a"
          filter={filter ?? "all"}
          q=""
          onSearchChange={vi.fn()}
        />
      </QueryClientProvider>,
    );
  }
  it("missing filter excludes calculated pieces and does not count PDF-declared cost as calculated", async () => {
    table(1280, "missing");
    await screen.findByText("Alpha");
    await waitFor(() => expect(screen.queryByText("Beta")).toBeNull());
    expect(screen.getByText("Custom")).toBeInTheDocument();
  });
  it("cards at 390px show same price/unknown/zero states and actions as the table", async () => {
    table(390);
    const list = await screen.findByRole("list", {
      name: "قائمة الأسعار الحالية للشركة",
    });
    expect(screen.queryByRole("table")).toBeNull();
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(within(items[0]!).getByText("0 ج.م")).toBeInTheDocument(); // explicit zero
    expect(within(items[1]!).getByText("لم يُحدد سعر بيع")).toBeInTheDocument(); // missing
    expect(
      within(items[2]!).getByText("تكلفة مستوردة من PDF"),
    ).toBeInTheDocument();
    expect(within(items[2]!).getByText("لم تُحسب بعد")).toBeInTheDocument();
    await waitFor(() =>
      expect(within(items[1]!).getByText("تغيّرت الخامات")).toBeInTheDocument(),
    );
    expect(
      within(items[0]!).getByRole("button", { name: "تعديل سعر Alpha" }),
    ).toBeInTheDocument();
  });
  it("empty filtered result offers reset", async () => {
    const onSearchChange = vi.fn();
    vi.mocked(listPieceRecipes).mockResolvedValue([]);
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 1280,
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <PriceListTable
          companyId="a"
          filter="changed"
          q=""
          onSearchChange={onSearchChange}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "إعادة ضبط البحث والتصفية" }),
    );
    expect(onSearchChange).toHaveBeenCalledWith({ q: "", filter: "all" });
  });
});

describe("review fixes: baseline version and copy during save", () => {
  const own: PieceRecipe = { ...source, item_key: 1, version: 2 };
  const props = {
    companyId: "a",
    itemKey: 1,
    name: "Target",
    sellingPrice: null,
    materials: [mat],
    onClose: vi.fn(),
    onSaved: async () => {},
    onRefresh: async () => {},
  };
  it("a refetched newer recipe version during a dirty edit flags conflict, keeps the draft and never saves over it", () => {
    const { rerender } = render(<PieceCostEditor {...props} recipe={own} />);
    fireEvent.change(screen.getByLabelText("المصنعية"), {
      target: { value: "70" },
    });
    rerender(<PieceCostEditor {...props} recipe={{ ...own, version: 3 }} />);
    expect(
      screen.getByText(/بعد أن بدأت التعديل من الإصدار 2/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("المصنعية")).toHaveValue("70");
    expect(
      screen.getByRole("button", { name: "حفظ تفاصيل التكلفة" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "حفظ تفاصيل التكلفة" }));
    expect(savePieceRecipe).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "تحديث التفاصيل" }),
    ).toBeEnabled();
  });
  it("saves against the captured baseline version", async () => {
    vi.mocked(savePieceRecipe).mockImplementation(
      async (_c, key, _v, lines, expenses) => ({
        ...own,
        item_key: key,
        lines,
        expenses,
        snapshot_total_piastres: 22_000,
        version: 3,
      }),
    );
    render(<PieceCostEditor {...props} recipe={own} />);
    fireEvent.change(screen.getByLabelText("المصنعية"), {
      target: { value: "70" },
    });
    fireEvent.click(screen.getByRole("button", { name: "حفظ تفاصيل التكلفة" }));
    await waitFor(() =>
      expect(savePieceRecipe).toHaveBeenCalledWith(
        "a",
        1,
        2,
        expect.any(Array),
        expect.objectContaining({ labor: 7_000 }),
      ),
    );
  });
  it("copy confirmation cannot replace the draft while a save is pending; the captured payload is unchanged", async () => {
    let resolve!: (r: PieceRecipe) => void;
    vi.mocked(savePieceRecipe).mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    render(
      <PieceCostEditor
        {...props}
        recipe={own}
        copySources={[{ key: 2, name: "Source", recipe: source }]}
      />,
    );
    fireEvent.change(screen.getByLabelText("المصنعية"), {
      target: { value: "70" },
    });
    fireEvent.click(
      screen.getByRole("combobox", { name: "القطعة المصدر للنسخ" }),
    );
    fireEvent.click(await screen.findByRole("option", { name: "Source" }));
    fireEvent.click(screen.getByRole("button", { name: /نسخ إلى المسودة/ }));
    fireEvent.click(screen.getByRole("button", { name: "حفظ تفاصيل التكلفة" }));
    const replace = screen.getByRole("button", { name: "استبدال المسودة" });
    expect(replace).toBeDisabled();
    fireEvent.click(replace);
    expect(
      screen.getByRole("button", { name: /نسخ إلى المسودة/ }),
    ).toBeDisabled();
    expect(screen.getByLabelText("المصنعية")).toHaveValue("70");
    expect(savePieceRecipe).toHaveBeenCalledWith(
      "a",
      1,
      2,
      expect.any(Array),
      expect.objectContaining({ labor: 7_000 }),
    );
    resolve({ ...own, snapshot_total_piastres: 0, version: 3 });
  });
});
