import { olderPageFits } from "@/lib/supplier/model";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StrictMode } from "react";
import { JotunAccount } from "./jotun-account";
import { UnsavedChangesDialog } from "@/components/app/unsaved-guard";
import { readAccount, submitWrite } from "@/lib/supplier/api";
import { safeError } from "@/lib/safe-errors";
import * as reports from "@/lib/projects/report-sheets";
const state = vi.hoisted(() => ({ role: "owner" }));
vi.mock("@/lib/session", () => ({
  useSession: () => ({
    status: "ready",
    current: { company_id: "c" },
    user: { id: "u" },
    effectiveRole: state.role,
  }),
  permissions: (r: string) => ({
    seeFinance: ["owner", "accountant"].includes(r),
  }),
}));
vi.mock("@/lib/projects/api", () => ({
  projectsKey: (...a: unknown[]) => ["projects", ...a],
  listProjects: vi.fn(async () => ({ items: [], next: null })),
}));
vi.mock("@/lib/supplier/api", async (o) => ({
  ...(await o<object>()),
  readAccount: vi.fn(),
  submitWrite: vi.fn(),
}));
const empty = {
  company_id: "c",
  initialized: false,
  balance_piastres: null,
  version: 0,
  opening_date: null,
  entries: [],
  has_more: false,
  observed_at: "2026-11-19T10:00:00Z",
  today: "2026-11-19",
};
const entry = {
  id: "e1",
  ordinal: 1,
  kind: "opening" as const,
  reference: null,
  document_date: "2026-11-01",
  amount_piastres: 0,
  delta_piastres: 0,
  balance_after_piastres: 0,
  note: null,
  reverses_id: null,
  reversed_by: null,
  project_id: null,
  created_at: "t",
};
function view() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <JotunAccount companyId="c" companyName="Synthetic" />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  state.role = "owner";
  vi.mocked(readAccount).mockResolvedValue(empty);
});
afterEach(cleanup);
describe("Jotun account", () => {
  it("downloads all movements of one version even when the screen only loaded the newest page", async () => {
    const older = { ...entry, reference: "DEMO-OPENING" };
    const latest = { ...entry, id: "e2", ordinal: 2, kind: "invoice" as const };
    const account = {
      ...empty,
      initialized: true,
      balance_piastres: 0,
      version: 2,
      opening_date: "2026-11-01",
      entries: [latest],
      has_more: true,
    };
    vi.mocked(readAccount).mockImplementation(async (_company, cursor) =>
      cursor === null
        ? account
        : { ...account, entries: [older], has_more: false },
    );
    const makeFile = vi
      .spyOn(reports, "sheetToXlsxBlob")
      .mockResolvedValue(new Blob());
    const download = vi
      .spyOn(reports, "downloadBlob")
      .mockImplementation(() => {});
    try {
      view();
      fireEvent.click(
        await screen.findByRole("button", { name: "تنزيل Excel" }),
      );
      await waitFor(() => expect(download).toHaveBeenCalledOnce());
      expect(readAccount).toHaveBeenCalledWith("c", 2, expect.any(AbortSignal));
      expect(makeFile.mock.calls[0]?.[0]).toEqual(
        expect.arrayContaining([
          expect.arrayContaining([
            expect.objectContaining({ value: "DEMO-OPENING" }),
          ]),
        ]),
      );
    } finally {
      makeFile.mockRestore();
      download.mockRestore();
    }
  });

  it("refuses to generate a file if the ledger version changes between pages", async () => {
    const latest = { ...entry, id: "e2", ordinal: 2 };
    const account = {
      ...empty,
      initialized: true,
      balance_piastres: 0,
      version: 2,
      opening_date: "2026-11-01",
      entries: [latest],
      has_more: true,
    };
    vi.mocked(readAccount).mockImplementation(async (_company, cursor) =>
      cursor === null
        ? account
        : { ...account, version: 3, entries: [entry], has_more: false },
    );
    const makeFile = vi.spyOn(reports, "sheetToXlsxBlob");
    try {
      view();
      fireEvent.click(
        await screen.findByRole("button", { name: "تنزيل Excel" }),
      );
      await screen.findByText(/تعذّر تحميل الكشف الكامل/);
      expect(makeFile).not.toHaveBeenCalled();
    } finally {
      makeFile.mockRestore();
    }
  });
  it("uninitialized shows unknown and an opening form; nothing is written without confirmation", async () => {
    view();
    await screen.findByText("لم يُهيأ الحساب بعد");
    expect(screen.queryByText(/0 ج.م/)).toBeNull();
    fireEvent.change(screen.getByLabelText("المبلغ (ج.م)"), {
      target: { value: "0" },
    });
    fireEvent.change(screen.getByLabelText("تاريخ الرصيد"), {
      target: { value: "2026-11-01" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "مراجعة الرصيد الافتتاحي" }),
    );
    expect(submitWrite).not.toHaveBeenCalled();
    expect(screen.getByText(/لا رصيد \(صفر\)/)).toBeInTheDocument();
  });
  it("future dates are rejected before any request", async () => {
    view();
    await screen.findByText("لم يُهيأ الحساب بعد");
    fireEvent.change(screen.getByLabelText("المبلغ (ج.م)"), {
      target: { value: "10" },
    });
    fireEvent.change(screen.getByLabelText("تاريخ الرصيد"), {
      target: { value: "2026-11-20" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "مراجعة الرصيد الافتتاحي" }),
    );
    expect(screen.getByText(/واليوم/)).toBeInTheDocument();
    expect(submitWrite).not.toHaveBeenCalled();
  });
  it("ambiguous failure retries the identical request UUID; fields stay locked", async () => {
    vi.mocked(submitWrite)
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce(entry);
    view();
    await screen.findByText("لم يُهيأ الحساب بعد");
    fireEvent.click(screen.getByLabelText("رصيد لصالحنا لدى جوتن"));
    fireEvent.change(screen.getByLabelText("المبلغ (ج.م)"), {
      target: { value: "200" },
    });
    fireEvent.change(screen.getByLabelText("تاريخ الرصيد"), {
      target: { value: "2026-11-01" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "مراجعة الرصيد الافتتاحي" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "تأكيد التسجيل" }));
    await screen.findByText(/يُرسل الطلب نفسه/);
    expect(screen.getByLabelText("المبلغ (ج.م)")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "الرجوع للتعديل" })).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "إعادة محاولة الطلب نفسه" }),
    );
    await waitFor(() => expect(submitWrite).toHaveBeenCalledTimes(2));
    const [a, b] = vi.mocked(submitWrite).mock.calls;
    expect(b![1]).toEqual(a![1]);
    expect(a![1]).toMatchObject({
      op: "initialize",
      direction: "credit",
      amount: 20000,
      date: "2026-11-01",
    });
  });
  it("a final conflict clears the captured request so a new confirmation is required", async () => {
    vi.mocked(readAccount).mockResolvedValue({
      ...empty,
      initialized: true,
      balance_piastres: 0,
      version: 1,
      opening_date: "2026-11-01",
      entries: [entry],
    });
    vi.mocked(submitWrite).mockRejectedValueOnce(
      safeError({ hint: "CONFLICT", message: "x" }),
    );
    view();
    await screen.findByText("تسجيل حركة");
    fireEvent.change(screen.getByLabelText("رقم الفاتورة"), {
      target: { value: "INV-1" },
    });
    fireEvent.change(screen.getByLabelText("تاريخ المستند"), {
      target: { value: "2026-11-02" },
    });
    fireEvent.change(screen.getByLabelText("إجمالي الفاتورة (ج.م)"), {
      target: { value: "1500" },
    });
    fireEvent.click(screen.getByRole("button", { name: "مراجعة الحركة" }));
    expect(screen.getByText(/تزيد ما علينا/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "تأكيد التسجيل" }));
    await screen.findByText(/لم يُسجَّل شيء/);
    expect(
      screen.getByRole("button", { name: "مراجعة الحركة" }),
    ).toBeInTheDocument();
    expect(vi.mocked(submitWrite).mock.calls[0]![1]).toMatchObject({
      op: "record",
      kind: "invoice",
      expected: 1,
      amount: 150000,
      direction: null,
    });
  });
  it("opening and already-reversed entries cannot be reversed; reversal requires a reason", async () => {
    vi.mocked(readAccount).mockResolvedValue({
      ...empty,
      initialized: true,
      balance_piastres: 150000,
      version: 2,
      opening_date: "2026-11-01",
      entries: [
        {
          ...entry,
          id: "e2",
          ordinal: 2,
          kind: "invoice",
          reference: "INV-1",
          amount_piastres: 150000,
          delta_piastres: 150000,
          balance_after_piastres: 150000,
        },
        entry,
      ],
    });
    view();
    await screen.findByText("كشف الحساب");
    expect(
      screen.queryByRole("button", { name: "عكس الحركة رقم 1" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "عكس الحركة رقم 2" }));
    fireEvent.click(screen.getByRole("button", { name: "مراجعة العكس" }));
    expect(screen.getByText(/3 أحرف/)).toBeInTheDocument();
    expect(submitWrite).not.toHaveBeenCalled();
  });
  it("statement refresh failure during an unknown outcome keeps the captured entry and retries the identical request", async () => {
    vi.mocked(readAccount).mockResolvedValue({
      ...empty,
      initialized: true,
      balance_piastres: 0,
      version: 1,
      opening_date: "2026-11-01",
      entries: [entry],
    });
    vi.mocked(submitWrite)
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce({
        ...entry,
        id: "e2",
        ordinal: 2,
        kind: "invoice" as const,
      });
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <JotunAccount companyId="c" companyName="Synthetic" />
      </QueryClientProvider>,
    );
    await screen.findByText("تسجيل حركة");
    fireEvent.change(screen.getByLabelText("رقم الفاتورة"), {
      target: { value: "INV-9" },
    });
    fireEvent.change(screen.getByLabelText("تاريخ المستند"), {
      target: { value: "2026-11-02" },
    });
    fireEvent.change(screen.getByLabelText("إجمالي الفاتورة (ج.م)"), {
      target: { value: "10" },
    });
    fireEvent.click(screen.getByRole("button", { name: "مراجعة الحركة" }));
    fireEvent.click(screen.getByRole("button", { name: "تأكيد التسجيل" }));
    await screen.findByText(/يُرسل الطلب نفسه/);
    vi.mocked(readAccount).mockRejectedValueOnce(new Error("offline"));
    await act(async () => {
      await client.refetchQueries();
    });
    await screen.findByText(/آخر قراءة ناجحة/);
    expect(screen.getByRole("button", { name: "تنزيل Excel" })).toBeDisabled();
    vi.mocked(readAccount).mockResolvedValue({
      ...empty,
      initialized: true,
      balance_piastres: 0,
      version: 1,
      opening_date: "2026-11-01",
      entries: [entry],
    });
    await act(async () => {
      await client.refetchQueries();
    });
    await waitFor(() =>
      expect(screen.queryByText(/آخر قراءة ناجحة/)).toBeNull(),
    );
    expect(screen.getByLabelText("رقم الفاتورة")).toHaveValue("INV-9");
    fireEvent.click(
      screen.getByRole("button", { name: "إعادة محاولة الطلب نفسه" }),
    );
    await waitFor(() => expect(submitWrite).toHaveBeenCalledTimes(2));
    const [a, b] = vi.mocked(submitWrite).mock.calls;
    expect(b![1]).toEqual(a![1]);
  });

  const opened = {
    ...empty,
    initialized: true,
    balance_piastres: 0,
    version: 1,
    opening_date: "2026-11-01",
    entries: [entry],
  };
  function fillInvoice(ref: string) {
    fireEvent.change(screen.getByLabelText("رقم الفاتورة"), {
      target: { value: ref },
    });
    fireEvent.change(screen.getByLabelText("تاريخ المستند"), {
      target: { value: "2026-11-02" },
    });
    fireEvent.change(screen.getByLabelText("إجمالي الفاتورة (ج.م)"), {
      target: { value: "10" },
    });
  }
  it("after a successful write the form stays locked until the slow statement refetch finishes", async () => {
    vi.mocked(readAccount).mockResolvedValue(opened);
    vi.mocked(submitWrite).mockResolvedValueOnce({
      ...entry,
      id: "e2",
      ordinal: 2,
      kind: "invoice" as const,
    });
    view();
    await screen.findByText("تسجيل حركة");
    fillInvoice("INV-1");
    fireEvent.click(screen.getByRole("button", { name: "مراجعة الحركة" }));
    let release!: (v: unknown) => void;
    vi.mocked(readAccount).mockImplementationOnce(
      () =>
        new Promise((r) => {
          release = r as never;
        }),
    );
    fireEvent.click(screen.getByRole("button", { name: "تأكيد التسجيل" }));
    await waitFor(() => expect(submitWrite).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(release).toBeTypeOf("function"));
    expect(screen.getByLabelText("رقم الفاتورة")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "مراجعة الحركة" })).toBeNull();
    await act(async () => {
      release({ ...opened, version: 2 });
    });
    await screen.findByText("تم التسجيل.");
    expect(screen.getByLabelText("رقم الفاتورة")).toBeEnabled();
    expect(screen.getByLabelText("رقم الفاتورة")).toHaveValue("");
  });
  it("success whose statement refresh fails says so distinctly", async () => {
    vi.mocked(readAccount).mockResolvedValue(opened);
    vi.mocked(submitWrite).mockResolvedValueOnce({
      ...entry,
      id: "e2",
      ordinal: 2,
      kind: "invoice" as const,
    });
    view();
    await screen.findByText("تسجيل حركة");
    fillInvoice("INV-1");
    fireEvent.click(screen.getByRole("button", { name: "مراجعة الحركة" }));
    vi.mocked(readAccount).mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByRole("button", { name: "تأكيد التسجيل" }));
    await screen.findByText(/تم التسجيل لكن تعذّر تحديث الكشف/);
  });
  it("in StrictMode a write completes and resets the form", async () => {
    vi.mocked(readAccount).mockResolvedValue(opened);
    vi.mocked(submitWrite).mockResolvedValueOnce({
      ...entry,
      id: "e2",
      ordinal: 2,
      kind: "invoice" as const,
    });
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <JotunAccount companyId="c" companyName="Synthetic" />
        </QueryClientProvider>
      </StrictMode>,
    );
    await screen.findByText("تسجيل حركة");
    fillInvoice("INV-1");
    fireEvent.click(screen.getByRole("button", { name: "مراجعة الحركة" }));
    fireEvent.click(screen.getByRole("button", { name: "تأكيد التسجيل" }));
    await screen.findByText("تم التسجيل.");
    expect(screen.getByLabelText("رقم الفاتورة")).toHaveValue("");
  });
  it("an older page that replies after the head moved to a new version is discarded", async () => {
    const e = (n: number) => ({
      ...entry,
      id: `e${n}`,
      ordinal: n,
      kind: "invoice" as const,
    });
    vi.mocked(readAccount).mockResolvedValue({
      ...opened,
      version: 3,
      entries: [e(3), e(2)],
      has_more: true,
    });
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <JotunAccount companyId="c" companyName="Synthetic" />
      </QueryClientProvider>,
    );
    await screen.findByText("كشف الحساب");
    let release!: (v: unknown) => void;
    vi.mocked(readAccount).mockImplementationOnce(
      () =>
        new Promise((r) => {
          release = r as never;
        }),
    );
    fireEvent.click(screen.getByRole("button", { name: "عرض حركات أقدم" }));
    vi.mocked(readAccount).mockResolvedValue({
      ...opened,
      version: 4,
      entries: [e(4), e(3)],
      has_more: true,
    });
    await act(async () => {
      await client.refetchQueries({ queryKey: ["supplier-account"] });
    });
    await act(async () => {
      release({ ...opened, version: 3, entries: [entry], has_more: false });
    });
    expect(screen.queryByText(/^#1 ·/)).toBeNull();
    expect(screen.getByText(/^#4 ·/)).toBeInTheDocument();
  });
  it("older pages must be strictly below the boundary with no duplicate IDs", () => {
    const e = (n: number, id = `e${n}`) => ({ ...entry, id, ordinal: n });
    expect(olderPageFits([e(3), e(2)], [e(1)], 2)).toBe(true);
    expect(olderPageFits([e(3), e(2)], [e(2, "x")], 2)).toBe(false);
    expect(olderPageFits([e(3), e(2)], [e(1, "e3")], 2)).toBe(false);
    expect(olderPageFits([e(3)], [e(1), e(2, "y")], 3)).toBe(false);
  });
  it("leave prompt for an unresolved save allows returning to the form but never discarding", () => {
    const onContinue = vi.fn();
    const onDiscard = vi.fn();
    render(
      <UnsavedChangesDialog
        open
        pending
        onContinue={onContinue}
        onDiscard={onDiscard}
      />,
    );
    expect(
      screen.getByRole("button", { name: "تجاهل التعديلات" }),
    ).toBeDisabled();
    fireEvent.click(
      screen.getByRole("button", {
        name: "الرجوع لحسم الحفظ / إعادة المحاولة",
      }),
    );
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(onDiscard).not.toHaveBeenCalled();
  });
});
