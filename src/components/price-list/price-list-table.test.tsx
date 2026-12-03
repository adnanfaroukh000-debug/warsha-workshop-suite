import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PriceListTable } from "./price-list-table";
import { listPriceOverrides, saveListPrice } from "@/lib/price-list-api";
import type { PriceOverride } from "@/lib/price-list-prices";
import { PRICE_LIST } from "@/lib/price-list";
import { readPdfCatalog } from "@/lib/pdf-import/catalog";
import { DEMO_SELLING_PIASTRES } from "@/lib/fictional-selling-prices";

vi.mock("./pdf-importer", () => ({ PdfImporter: () => null }));
vi.mock("@/lib/pdf-import/catalog", () => ({
  pdfCatalogKey: (c: string) => ["pdf-piece-catalog", c],
  readPdfCatalog: vi.fn(async () => ({
    pieces: [],
    declared: [],
    batches: [],
  })),
}));
vi.mock("@/lib/price-list-api", () => ({
  listPriceOverrides: vi.fn(),
  saveListPrice: vi.fn(),
}));
vi.mock("@/lib/piece-cost-api", () => ({
  costingKey: (company: string, section: string) => [
    "piece-costing",
    company,
    section,
  ],
  listCostMaterials: vi.fn(async () => []),
  listPieceRecipes: vi.fn(async () => []),
  savePieceRecipe: vi.fn(),
}));
const stores: Record<string, PriceOverride[]> = {};
function view(company = "a") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <PriceListTable key={company} companyId={company} />
      </QueryClientProvider>,
    ),
  };
}
async function edit(name = "Concertina Wall") {
  fireEvent.click(
    await screen.findByRole("button", { name: `تعديل سعر ${name}` }),
  );
  return screen.getByRole("textbox", { name: `سعر ${name} بالجنيه` });
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(readPdfCatalog).mockResolvedValue({
    pieces: PRICE_LIST.map((p, i) => ({ ...p, key: i + 1 })),
    declared: [],
    batches: [],
  });
  stores["a"] = [];
  stores["b"] = [];
  vi.mocked(listPriceOverrides).mockImplementation(async (company) =>
    Array.from(
      { length: 26 },
      (_, i) =>
        (stores[company] ?? []).find((r) => r.item_key === i + 1) ?? {
          company_id: company,
          item_key: i + 1,
          price_piastres: DEMO_SELLING_PIASTRES[i] ?? 0,
          version: 0,
          updated_at: "now",
          updated_by: "qa",
        },
    ),
  );
  vi.mocked(saveListPrice).mockImplementation(
    async (company, key, price, version) => {
      const row = {
        company_id: company,
        item_key: key,
        price_piastres: price,
        version: version + 1,
        updated_at: "2026-11-14",
        updated_by: "qa",
      };
      stores[company] = [
        ...(stores[company] ?? []).filter((r) => r.item_key !== key),
        row,
      ];
      return row;
    },
  );
});
afterEach(cleanup);
describe("inline price editing", () => {
  it("distinguishes committed selling save from failed readback without a second write", async () => {
    view();
    fireEvent.change(await edit(), { target: { value: "88" } });
    vi.mocked(listPriceOverrides).mockRejectedValue(new Error("تعذّر القراءة"));
    fireEvent.click(screen.getByRole("button", { name: "حفظ" }));
    await screen.findByText(
      "تم حفظ السعر، لكن تعذّر تحديث القائمة؛ أعد التحميل دون تكرار الحفظ.",
    );
    expect(saveListPrice).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole("button", { name: "حفظ" }),
    ).not.toBeInTheDocument();
  });
  it("saves decimals via version 0 and reads saved prices after revisit", async () => {
    const first = view();
    const invalidate = vi.spyOn(first.client, "invalidateQueries");
    fireEvent.change(await edit(), { target: { value: "125.50" } });
    fireEvent.click(screen.getByRole("button", { name: "حفظ" }));
    await screen.findByText("تم حفظ السعر");
    expect(saveListPrice).toHaveBeenCalledWith("a", 1, 12550, 0);
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["price-notifications", "a"],
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["piece-costing", "a", "events"],
    });
    first.unmount();
    view();
    expect(await screen.findByText("125.50 ج.م")).toBeInTheDocument();
  });
  it("keeps the stable source key under search and saves numeric zero", async () => {
    view();
    fireEvent.change(screen.getByRole("textbox", { name: "بحث باسم المنتج" }), {
      target: { value: "Coffee Table" },
    });
    fireEvent.change(await edit("Coffee Table"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "حفظ" }));
    await screen.findByText("تم حفظ السعر");
    expect(saveListPrice).toHaveBeenCalledWith("a", 22, 0, 0);
  });
  it.each(["-1", "1.001", "100000000.01"])(
    "does not submit invalid value %s",
    async (value) => {
      view();
      fireEvent.change(await edit(), { target: { value } });
      expect(screen.getByRole("button", { name: "حفظ" })).toBeDisabled();
      expect(saveListPrice).not.toHaveBeenCalled();
    },
  );
  it("retains failed edits without claiming success", async () => {
    vi.mocked(saveListPrice).mockRejectedValue(new Error("تعذّر الحفظ"));
    view();
    fireEvent.change(await edit(), { target: { value: "77" } });
    fireEvent.click(screen.getByRole("button", { name: "حفظ" }));
    await screen.findByRole("alert");
    expect(screen.queryByText("تم حفظ السعر")).not.toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: "سعر Concertina Wall بالجنيه" }),
    ).toHaveValue("77");
  });
  it("requires refresh after a version conflict and reads the concurrent price", async () => {
    vi.mocked(saveListPrice).mockRejectedValue(
      Object.assign(new Error("السعر اتغير"), { code: "CONFLICT" }),
    );
    view();
    await edit();
    fireEvent.click(screen.getByRole("button", { name: "حفظ" }));
    await screen.findByRole("alert");
    expect(screen.getByRole("button", { name: "حفظ" })).toBeDisabled();
    stores["a"] = [
      {
        company_id: "a",
        item_key: 1,
        price_piastres: 99,
        version: 2,
        updated_at: "now",
        updated_by: "other",
      },
    ];
    fireEvent.click(screen.getByRole("button", { name: "تحديث القائمة" }));
    await screen.findByText("0.99 ج.م");
    await edit();
    fireEvent.click(screen.getByRole("button", { name: "حفظ" }));
    await waitFor(() =>
      expect(saveListPrice).toHaveBeenLastCalledWith("a", 1, 99, 2),
    );
  });
  it("shows query failures instead of defaults or save controls", async () => {
    vi.mocked(listPriceOverrides).mockRejectedValue(
      new Error("الجدول غير متاح"),
    );
    view();
    await screen.findByRole("alert");
    expect(screen.queryByText("762 ج.م")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "تعديل سعر Concertina Wall" }),
    ).not.toBeInTheDocument();
  });
  it("drops pending edits on company switch and scopes late results to company A", async () => {
    let resolve: ((row: PriceOverride) => void) | undefined;
    vi.mocked(saveListPrice).mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const first = view();
    fireEvent.change(await edit(), { target: { value: "444" } });
    fireEvent.click(screen.getByRole("button", { name: "حفظ" }));
    await waitFor(() => expect(saveListPrice).toHaveBeenCalled());
    first.unmount();
    view("b");
    await screen.findByRole("button", { name: "تعديل سعر Concertina Wall" });
    resolve?.({
      company_id: "a",
      item_key: 1,
      price_piastres: 44400,
      version: 1,
      updated_at: "now",
      updated_by: "qa",
    });
    await waitFor(() =>
      expect(screen.queryByText("تم حفظ السعر")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("762 ج.م")).toBeInTheDocument();
  });
});
describe("review fixes: refresh and search never drop or hide a dirty edit", () => {
  it("top Refresh asks first; Continue keeps the draft without refetching, Discard then refreshes", async () => {
    view();
    const box = await edit();
    fireEvent.change(box, { target: { value: "91" } });
    const calls = vi.mocked(listPriceOverrides).mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "تحديث القائمة" }));
    expect(screen.getByText("لديك تعديلات غير محفوظة")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "متابعة التحرير" }));
    expect(
      screen.getByRole("textbox", { name: "سعر Concertina Wall بالجنيه" }),
    ).toHaveValue("91");
    expect(vi.mocked(listPriceOverrides).mock.calls.length).toBe(calls);
    fireEvent.click(screen.getByRole("button", { name: "تحديث القائمة" }));
    fireEvent.click(screen.getByRole("button", { name: "تجاهل التعديلات" }));
    await waitFor(() =>
      expect(vi.mocked(listPriceOverrides).mock.calls.length).toBeGreaterThan(
        calls,
      ),
    );
    expect(
      screen.queryByRole("textbox", { name: "سعر Concertina Wall بالجنيه" }),
    ).toBeNull();
    expect(saveListPrice).not.toHaveBeenCalled();
  });
  it("a search that excludes the edited row keeps the dirty edit visible", async () => {
    view();
    const box = await edit();
    fireEvent.change(box, { target: { value: "77" } });
    fireEvent.change(screen.getByRole("textbox", { name: "بحث باسم المنتج" }), {
      target: { value: "zzz-no-match" },
    });
    expect(
      screen.getByRole("textbox", { name: "سعر Concertina Wall بالجنيه" }),
    ).toHaveValue("77");
  });
  it("navigation actions are ignored while a price save is pending", async () => {
    let resolve!: (v: PriceOverride) => void;
    vi.mocked(saveListPrice).mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    view();
    const box = await edit();
    fireEvent.change(box, { target: { value: "66" } });
    fireEvent.click(screen.getByRole("button", { name: "حفظ" }));
    fireEvent.click(screen.getByRole("button", { name: "تحديث القائمة" }));
    expect(screen.queryByText("لديك تعديلات غير محفوظة")).toBeNull();
    resolve({
      company_id: "a",
      item_key: 1,
      price_piastres: 6600,
      version: 1,
      updated_at: "2026-11-19",
      updated_by: "qa",
    });
    await screen.findByText("تم حفظ السعر");
  });
});
