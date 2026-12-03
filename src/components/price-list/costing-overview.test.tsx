import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { vi, it, expect, afterEach } from "vitest";
import { CostingOverview } from "./costing-overview";
import { readPdfCatalog } from "@/lib/pdf-import/catalog";
vi.mock("@/lib/pdf-import/catalog", () => ({
  pdfCatalogKey: (c: string) => ["pdf-piece-catalog", c],
  readPdfCatalog: vi.fn(),
}));
vi.mock("@/lib/piece-cost-api", () => ({
  costingKey: (c: string, s: string) => [c, s],
  listPieceRecipes: async () => [],
  listCostMaterials: async () => [],
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function view() {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <CostingOverview companyId="c" />
    </QueryClientProvider>,
  );
}
it("pending catalog does not invent 26 missing costs", async () => {
  vi.mocked(readPdfCatalog).mockReturnValue(new Promise(() => {}));
  view();
  expect(
    await screen.findByText("جارٍ تحميل ملخص التكلفة…"),
  ).toBeInTheDocument();
  expect(screen.queryByText("26")).toBeNull();
});
it("catalog error is unavailable with retry then uses actual custom count", async () => {
  vi.mocked(readPdfCatalog)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({
      pieces: Array.from({ length: 29 }, (_, i) => ({
        key: i + 1,
        name: `QA${i}`,
      })),
      declared: [],
      batches: [],
    });
  view();
  await screen.findByRole("alert");
  expect(screen.queryByText("26")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "إعادة المحاولة" }));
  expect((await screen.findAllByText("29")).length).toBe(1);
});
