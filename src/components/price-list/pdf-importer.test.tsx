import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { vi, it, expect, afterEach, beforeEach } from "vitest";
import { PdfImporter } from "./pdf-importer";
import { commitPdfImport, readPdfCatalog } from "@/lib/pdf-import/catalog";
const identity = vi.hoisted(() => ({ role: "owner" }));
vi.mock("@/lib/session", () => ({
  useSession: () => ({
    status: "ready",
    user: { id: "qa" },
    effectiveRole: identity.role,
  }),
}));
vi.mock("@/integrations/external/client", () => ({
  externalSupabase: {
    auth: {
      getSession: async () => ({
        data: { session: { access_token: "synthetic" } },
      }),
    },
    rpc: vi.fn(),
  },
}));
vi.mock("@/lib/pdf-import/catalog", () => ({
  pdfCatalogKey: (c: string) => ["pdf-piece-catalog", c],
  readPdfCatalog: vi.fn(),
  commitPdfImport: vi.fn(),
}));
vi.mock("@/lib/price-list-api", () => ({
  listPriceOverrides: async () => [
    { item_key: 1, price_piastres: 76200, version: 0 },
  ],
}));
vi.mock("@/lib/piece-cost-api", () => ({
  costingKey: (c: string, s: string) => [c, s],
  listPieceRecipes: async () => [
    { item_key: 1, current_total_piastres: 10000 },
  ],
}));
function view() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <PdfImporter companyId="c" />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  identity.role = "owner";
  vi.mocked(readPdfCatalog).mockResolvedValue({
    pieces: [{ key: 1, name: "Existing" }],
    declared: [],
    batches: [],
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            type: "result",
            extraction: {
              currency: "EGP",
              headers_clear: true,
              warnings: [],
              rows: [
                {
                  name: "New Shelf",
                  cost: "125.50",
                  selling: "210",
                  page: 1,
                  warnings: [],
                },
              ],
            },
            hash: "a".repeat(64),
            filename: "qa.pdf",
          }) + "\n",
        ),
    ),
  );
  vi.mocked(commitPdfImport).mockResolvedValue({
    company_id: "c",
    request_id: "qa",
    rows: [
      {
        item_key: 27,
        name: "New Shelf",
        selling_piastres: 21000,
        cost_piastres: 12550,
      },
    ],
    created_at: "now",
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});
async function analyze() {
  fireEvent.click(
    screen.getByRole("button", { name: "استيراد PDF بالذكاء الاصطناعي" }),
  );
  fireEvent.change(screen.getByLabelText(/PDF —/), {
    target: {
      files: [new File(["%PDF-"], "qa.pdf", { type: "application/pdf" })],
    },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "تحليل بالذكاء الاصطناعي" }),
  );
  await screen.findByLabelText("اسم الصف 1");
}
it.each(["factory", "warehouse"])(
  "%s never mounts financial uploader",
  (role) => {
    identity.role = role;
    view();
    expect(screen.queryByRole("button")).toBeNull();
    expect(readPdfCatalog).not.toHaveBeenCalled();
  },
);
it("selection/analysis/cancel make no business write", async () => {
  view();
  await analyze();
  expect(commitPdfImport).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "إغلاق دون حفظ جديد" }));
  expect(commitPdfImport).not.toHaveBeenCalled();
});
it("explicit new target review then atomic confirmation with exact piastres", async () => {
  view();
  await analyze();
  fireEvent.change(screen.getByLabelText("القطعة المستهدفة للصف 1"), {
    target: { value: "new" },
  });
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "مراجعة التأكيد" }),
    ).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "مراجعة التأكيد" }));
  expect(commitPdfImport).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "تأكيد وحفظ الدفعة" }));
  await waitFor(() =>
    expect(commitPdfImport).toHaveBeenCalledWith(
      "c",
      expect.any(String),
      "a".repeat(64),
      "qa.pdf",
      [
        {
          item_key: null,
          name: "New Shelf",
          cost_piastres: 12550,
          selling_piastres: 21000,
          cost_version: 0,
          selling_version: 0,
          page: 1,
        },
      ],
    ),
  );
});
it("missing cost blocks confirmation while source calculator remains separate", async () => {
  view();
  await analyze();
  fireEvent.change(screen.getByLabelText("القطعة المستهدفة للصف 1"), {
    target: { value: "1" },
  });
  expect(await screen.findByText(/فرق المصدرين/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("تكلفة الصف 1"), {
    target: { value: "" },
  });
  expect(screen.getByRole("button", { name: "مراجعة التأكيد" })).toBeDisabled();
  expect(commitPdfImport).not.toHaveBeenCalled();
});

it("background revision change invalidates named confirmation without silent overwrite", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <PdfImporter companyId="c" />
    </QueryClientProvider>,
  );
  await analyze();
  fireEvent.change(screen.getByLabelText("القطعة المستهدفة للصف 1"), {
    target: { value: "1" },
  });
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "مراجعة التأكيد" }),
    ).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "مراجعة التأكيد" }));
  expect(
    screen.getByRole("button", { name: "تأكيد وحفظ الدفعة" }),
  ).toBeInTheDocument();
  client.setQueryData(priceListKey("c"), [
    { item_key: 1, price_piastres: 90000, version: 2 },
  ]);
  await waitFor(() =>
    expect(
      screen.queryByRole("button", { name: "تأكيد وحفظ الدفعة" }),
    ).not.toBeInTheDocument(),
  );
  expect(commitPdfImport).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "مراجعة التأكيد" })).toBeDisabled();
  fireEvent.click(
    screen.getByRole("button", { name: "تحديث القيم السابقة / تأكيد القراءة" }),
  );
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "مراجعة التأكيد" }),
    ).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "مراجعة التأكيد" }));
  expect(screen.getByText(/Existing — تكلفة مستوردة/)).toBeInTheDocument();
});
import { priceListKey } from "@/lib/price-list-prices";
it("included missing amount blocks; excluded row is not deleted and explicit zeros import", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            type: "result",
            extraction: {
              currency: "EGP",
              headers_clear: true,
              warnings: [],
              rows: [
                {
                  name: "QA Zero",
                  cost: "0",
                  selling: "0",
                  page: 1,
                  warnings: [],
                },
                {
                  name: "Missing",
                  cost: null,
                  selling: "35",
                  page: 2,
                  warnings: ["missing cost"],
                },
              ],
            },
            hash: "a".repeat(64),
            filename: "qa.pdf",
          }) + "\n",
        ),
    ),
  );
  view();
  await analyze();
  fireEvent.change(screen.getByLabelText("القطعة المستهدفة للصف 1"), {
    target: { value: "new" },
  });
  fireEvent.change(screen.getByLabelText("القطعة المستهدفة للصف 2"), {
    target: { value: "new" },
  });
  expect(screen.getByRole("button", { name: "مراجعة التأكيد" })).toBeDisabled();
  fireEvent.click(screen.getByLabelText("تضمين الصف 2 في الاستيراد"));
  expect(screen.getByLabelText("تكلفة الصف 2")).toHaveValue("");
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "مراجعة التأكيد" }),
    ).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "مراجعة التأكيد" }));
  fireEvent.click(screen.getByRole("button", { name: "تأكيد وحفظ الدفعة" }));
  await waitFor(() =>
    expect(commitPdfImport).toHaveBeenCalledWith(
      "c",
      expect.any(String),
      "a".repeat(64),
      "qa.pdf",
      [
        {
          item_key: null,
          name: "QA Zero",
          cost_piastres: 0,
          selling_piastres: 0,
          cost_version: 0,
          selling_version: 0,
          page: 1,
        },
      ],
    ),
  );
});
it("requires at least one included row", async () => {
  view();
  await analyze();
  fireEvent.click(screen.getByLabelText("تضمين الصف 1 في الاستيراد"));
  expect(screen.getByRole("button", { name: "مراجعة التأكيد" })).toBeDisabled();
  expect(commitPdfImport).not.toHaveBeenCalled();
});
it("uncertain timeout retry uses exact captured request and payload even after cache changes", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <PdfImporter companyId="c" />
    </QueryClientProvider>,
  );
  vi.mocked(commitPdfImport).mockRejectedValueOnce(new Error("timeout"));
  await analyze();
  fireEvent.change(screen.getByLabelText("القطعة المستهدفة للصف 1"), {
    target: { value: "1" },
  });
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "مراجعة التأكيد" }),
    ).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "مراجعة التأكيد" }));
  fireEvent.click(screen.getByRole("button", { name: "تأكيد وحفظ الدفعة" }));
  await screen.findByText(/لم نتأكد من نتيجة الحفظ/);
  const first = vi.mocked(commitPdfImport).mock.calls[0];
  client.setQueryData(priceListKey("c"), [
    { item_key: 1, price_piastres: 99000, version: 3 },
  ]);
  fireEvent.click(screen.getByRole("button", { name: "مراجعة التأكيد" }));
  fireEvent.click(screen.getByRole("button", { name: "تأكيد وحفظ الدفعة" }));
  await waitFor(() => expect(commitPdfImport).toHaveBeenCalledTimes(2));
  expect(vi.mocked(commitPdfImport).mock.calls[1]).toEqual(first);
});

async function attemptTimeout() {
  await analyze();
  fireEvent.change(screen.getByLabelText("القطعة المستهدفة للصف 1"), {
    target: { value: "1" },
  });
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "مراجعة التأكيد" }),
    ).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "مراجعة التأكيد" }));
  fireEvent.click(screen.getByRole("button", { name: "تأكيد وحفظ الدفعة" }));
  await screen.findByText(/لم نتأكد من نتيجة الحفظ/);
}
const confirmAgain = () => {
  fireEvent.click(screen.getByRole("button", { name: "مراجعة التأكيد" }));
  fireEvent.click(screen.getByRole("button", { name: "تأكيد وحفظ الدفعة" }));
};
it("commit-then-timeout → cache change → Refresh → retry reuses the same UUID and original payload; verified receipt stops writes", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <PdfImporter companyId="c" />
    </QueryClientProvider>,
  );
  vi.mocked(commitPdfImport).mockRejectedValueOnce(new Error("timeout"));
  await attemptTimeout();
  const first = vi.mocked(commitPdfImport).mock.calls[0];
  vi.mocked(readPdfCatalog).mockResolvedValue({
    pieces: [{ key: 1, name: "Existing" }],
    declared: [{ item_key: 1, version: 4, cost_piastres: 12550 }],
    batches: [],
  } as never);
  fireEvent.click(
    screen.getByRole("button", { name: "تحديث القيم السابقة / تأكيد القراءة" }),
  );
  await screen.findByText(/نتيجة محاولة الحفظ السابقة غير مؤكدة/);
  expect(screen.getByLabelText("اسم الصف 1")).toBeDisabled();
  confirmAgain();
  await waitFor(() => expect(commitPdfImport).toHaveBeenCalledTimes(2));
  expect(vi.mocked(commitPdfImport).mock.calls[1]).toEqual(first);
  await screen.findByText(/تم حفظ الدفعة|تم الحفظ/);
  expect(screen.getByRole("button", { name: "مراجعة التأكيد" })).toBeDisabled();
});
it("hiding the dialog keeps the unresolved attempt; reopening retries the identical request", async () => {
  view();
  vi.mocked(commitPdfImport).mockRejectedValueOnce(new Error("timeout"));
  await attemptTimeout();
  const first = vi.mocked(commitPdfImport).mock.calls[0];
  fireEvent.click(
    screen.getByRole("button", { name: /إخفاء — تبقى محاولة الحفظ/ }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "استيراد PDF بالذكاء الاصطناعي" }),
  );
  expect(screen.getByLabelText("اسم الصف 1")).toHaveValue("New Shelf");
  confirmAgain();
  await waitFor(() => expect(commitPdfImport).toHaveBeenCalledTimes(2));
  expect(vi.mocked(commitPdfImport).mock.calls[1]).toEqual(first);
});
it("definitive CONFLICT permits a fresh review only after the known rejection, with a new request UUID", async () => {
  view();
  vi.mocked(commitPdfImport).mockRejectedValueOnce(
    Object.assign(new Error("تعارض"), { code: "CONFLICT" }),
  );
  await analyze();
  fireEvent.change(screen.getByLabelText("القطعة المستهدفة للصف 1"), {
    target: { value: "1" },
  });
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "مراجعة التأكيد" }),
    ).toBeEnabled(),
  );
  confirmAgain();
  await screen.findByText(/رفض الخادم الطلب/);
  const first = vi.mocked(commitPdfImport).mock.calls[0]!;
  expect(screen.getByLabelText("اسم الصف 1")).toBeEnabled();
  fireEvent.click(
    screen.getByRole("button", { name: "تحديث القيم السابقة / تأكيد القراءة" }),
  );
  await screen.findByText(/تم تحديث القيم السابقة/);
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "مراجعة التأكيد" }),
    ).toBeEnabled(),
  );
  confirmAgain();
  await waitFor(() => expect(commitPdfImport).toHaveBeenCalledTimes(2));
  expect(vi.mocked(commitPdfImport).mock.calls[1]![1]).not.toBe(first[1]);
});
