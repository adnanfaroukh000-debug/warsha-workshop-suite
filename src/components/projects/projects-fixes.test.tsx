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
import { ProjectEditor } from "./projects-module";
import { ProjectReport } from "./cost-report";
import {
  getProjectRevision,
  previewProject,
  saveProjectRevision,
  listProjects,
} from "@/lib/projects/api";
import { downloadBlob, sheetToXlsxBlob } from "@/lib/projects/report-sheets";
import { financeAccess } from "@/lib/projects/finance-access";
import { externalSupabase } from "@/integrations/external/client";

const state = vi.hoisted(() => ({
  user: "u0",
  refresh: vi.fn(async () => {}),
}));
vi.mock("@/lib/session", () => ({
  useSession: () => ({
    status: "ready",
    current: { company_id: "c" },
    user: { id: state.user },
    effectiveRole: "owner",
    refresh: state.refresh,
  }),
  permissions: (r: string) => ({
    seeFinance: ["owner", "accountant"].includes(r),
  }),
}));
vi.mock("@/components/app/unsaved-guard", () => ({
  RouteLeaveGuard: () => null,
  UnsavedChangesDialog: () => null,
}));
vi.mock("@/lib/pdf-import/catalog", () => ({
  pdfCatalogKey: (c: string) => ["cat", c],
  readPdfCatalog: vi.fn(async () => ({
    pieces: [{ key: 1, name: "قطعة تجريبية" }],
  })),
}));
vi.mock("@/lib/projects/api", async (o) => ({
  ...(await o<object>()),
  getProjectRevision: vi.fn(),
  previewProject: vi.fn(),
  saveProjectRevision: vi.fn(),
}));
vi.mock("@/lib/projects/report-sheets", () => ({
  projectSheet: vi.fn(() => []),
  pieceSheet: vi.fn(() => []),
  safeFilename: (s: string) => s,
  sheetToXlsxBlob: vi.fn(),
  downloadBlob: vi.fn(),
}));
vi.mock("@/integrations/external/client", () => ({
  externalSupabase: { rpc: vi.fn() },
}));

const totals = {
  cost_known_piastres: 0,
  cost_unknown_count: 1,
  cost_total_piastres: null,
  selling_known_piastres: 76200,
  selling_unknown_count: 0,
  selling_total_piastres: 76200,
};
const preview = {
  ...totals,
  company_id: "c",
  lines: [],
  fingerprint: "b".repeat(64),
  observed_at: "2026-11-19T10:00:00Z",
};
const revision = {
  ...totals,
  company_id: "c",
  project_id: "p",
  version: 1,
  name: "مشروع تجريبي",
  notes: null,
  supplier_key: null,
  lines: [],
  fingerprint: "b".repeat(64),
  created_at: "2026-11-19T10:00:00Z",
  actor_id: "u",
};
const draft = {
  name: "مشروع تجريبي",
  notes: "",
  supplier: null,
  lines: [{ item_key: 1, quantity: "1", cost_source: "unknown" as const }],
};
const client = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });
let n = 0;
beforeEach(() => {
  vi.clearAllMocks();
  state.user = `u${++n}`;
  vi.mocked(previewProject).mockResolvedValue(preview as never);
});
afterEach(cleanup);

async function toReview(onSaved = vi.fn()) {
  render(
    <QueryClientProvider client={client()}>
      <ProjectEditor
        companyId="c"
        projectId="p"
        baseVersion={0}
        initial={draft as never}
        onCancel={() => {}}
        onSaved={onSaved}
      />
    </QueryClientProvider>,
  );
  const btn = await screen.findByRole("button", {
    name: "مراجعة التكلفة قبل الحفظ",
  });
  await waitFor(() => expect(btn).toBeEnabled());
  fireEvent.click(btn);
  await screen.findByRole("region", { name: "مراجعة قبل الحفظ" });
  return onSaved;
}

describe("Project editor freeze and exact retry", () => {
  it("timeout → edit attempt → retry sends the identical captured request; fields stay frozen", async () => {
    vi.mocked(saveProjectRevision)
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce(revision as never);
    const onSaved = await toReview();
    fireEvent.click(screen.getByRole("button", { name: "حفظ الإصدار 1" }));
    const retry = await screen.findByRole("button", {
      name: "إعادة محاولة الحفظ نفسه",
    });
    const name = screen.getByLabelText("اسم المشروع");
    expect(name).toBeDisabled();
    fireEvent.change(name, { target: { value: "اسم آخر" } });
    expect(name).toHaveValue("مشروع تجريبي");
    fireEvent.click(retry);
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const [a, b] = vi.mocked(saveProjectRevision).mock.calls.map((c) => c[0]);
    expect(b).toEqual(a);
    expect(b?.requestId).toBe(a?.requestId);
    expect(b?.fingerprint).toBe("b".repeat(64));
  });
  it("fields are disabled while a save is pending and the success applies once", async () => {
    let resolve!: (v: unknown) => void;
    vi.mocked(saveProjectRevision).mockReturnValueOnce(
      new Promise((r) => {
        resolve = r;
      }) as never,
    );
    const onSaved = await toReview();
    fireEvent.click(screen.getByRole("button", { name: "حفظ الإصدار 1" }));
    await waitFor(() =>
      expect(screen.getByLabelText("اسم المشروع")).toBeDisabled(),
    );
    expect(screen.getByLabelText("الكمية")).toBeDisabled();
    await act(async () => {
      resolve(revision);
    });
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  });
  it("fields are frozen while a preview is in flight (no stale preview can attach to a newer draft)", async () => {
    vi.mocked(previewProject).mockReturnValueOnce(
      new Promise(() => {}) as never,
    );
    render(
      <QueryClientProvider client={client()}>
        <ProjectEditor
          companyId="c"
          projectId="p"
          baseVersion={0}
          initial={draft as never}
          onCancel={() => {}}
          onSaved={() => {}}
        />
      </QueryClientProvider>,
    );
    const btn = await screen.findByRole("button", {
      name: "مراجعة التكلفة قبل الحفظ",
    });
    await waitFor(() => expect(btn).toBeEnabled());
    fireEvent.click(btn);
    await waitFor(() =>
      expect(screen.getByLabelText("اسم المشروع")).toBeDisabled(),
    );
  });
  it("an unattempted review is discarded by an edit and cannot be saved against the newer draft", async () => {
    await toReview();
    fireEvent.change(screen.getByLabelText("اسم المشروع"), {
      target: { value: "اسم أحدث" },
    });
    expect(
      screen.queryByRole("region", { name: "مراجعة قبل الحفظ" }),
    ).toBeNull();
    expect(saveProjectRevision).not.toHaveBeenCalled();
  });
});

describe("Report access loss", () => {
  const denial = () =>
    Object.assign(new Error("لا تملك الصلاحية"), { code: "FORBIDDEN" });
  it("cached report + revocation on export refetch hides values, re-verifies session and downloads nothing", async () => {
    vi.mocked(getProjectRevision)
      .mockResolvedValueOnce(revision as never)
      .mockRejectedValueOnce(denial());
    render(
      <QueryClientProvider client={client()}>
        <ProjectReport
          companyId="c"
          companyName="Synthetic"
          projectId="p"
          version={1}
        />
      </QueryClientProvider>,
    );
    await screen.findByText("مشروع تجريبي");
    fireEvent.click(screen.getByRole("button", { name: "تنزيل Excel" }));
    await screen.findByText(/لم تعد تملك صلاحية عرض هذا التقرير/);
    expect(screen.queryByText("مشروع تجريبي")).toBeNull();
    expect(sheetToXlsxBlob).not.toHaveBeenCalled();
    expect(downloadBlob).not.toHaveBeenCalled();
  });
  it("late Excel generation after an identity block never downloads", async () => {
    let finish!: (b: Blob) => void;
    vi.mocked(getProjectRevision).mockResolvedValue(revision as never);
    vi.mocked(sheetToXlsxBlob).mockReturnValueOnce(
      new Promise((r) => {
        finish = r;
      }),
    );
    const qc = client();
    render(
      <QueryClientProvider client={qc}>
        <ProjectReport
          companyId="c"
          companyName="Synthetic"
          projectId="p"
          version={1}
        />
      </QueryClientProvider>,
    );
    await screen.findByText("مشروع تجريبي");
    fireEvent.click(screen.getByRole("button", { name: "تنزيل Excel" }));
    await waitFor(() => expect(sheetToXlsxBlob).toHaveBeenCalled());
    act(() => financeAccess(qc).invalidate());
    await act(async () => {
      finish(new Blob(["x"]));
    });
    expect(downloadBlob).not.toHaveBeenCalled();
  });
  it("transient failure keeps last good read dated with print/export disabled", async () => {
    vi.mocked(getProjectRevision)
      .mockResolvedValueOnce(revision as never)
      .mockRejectedValueOnce(new Error("network"));
    const qc = client();
    render(
      <QueryClientProvider client={qc}>
        <ProjectReport
          companyId="c"
          companyName="Synthetic"
          projectId="p"
          version={1}
        />
      </QueryClientProvider>,
    );
    await screen.findByText("مشروع تجريبي");
    await act(async () => {
      await qc.refetchQueries();
    });
    await screen.findByText(/آخر قراءة ناجحة/);
    expect(screen.getByRole("button", { name: "تنزيل Excel" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /طباعة/ })).toBeDisabled();
  });
});

describe("Project list composite cursor", () => {
  const row = (id: string) => ({
    id,
    version: 1,
    updated_at: "2026-11-19T10:00:00.123456+00:00",
    name: "م",
    supplier_key: null,
    line_count: 1,
    ...totals,
  });
  it("sends (updated_at, id) with the raw microsecond timestamp", async () => {
    const rows = Array.from({ length: 50 }, (_, i) =>
      row(`00000000-0000-0000-0000-${String(i).padStart(12, "0")}`),
    );
    vi.mocked(externalSupabase.rpc)
      .mockReturnValueOnce(
        Promise.resolve({ data: rows, error: null }) as never,
      )
      .mockReturnValueOnce(
        Promise.resolve({ data: [row("x")], error: null }) as never,
      );
    const first = await listProjects("c", null);
    expect(first.next).toEqual({
      at: "2026-11-19T10:00:00.123456+00:00",
      id: rows[49]!.id,
    });
    const second = await listProjects("c", first.next);
    expect(vi.mocked(externalSupabase.rpc).mock.calls[1]![1]).toEqual({
      _company: "c",
      _before_at: "2026-11-19T10:00:00.123456+00:00",
      _before_id: rows[49]!.id,
      _limit: 50,
    });
    expect(second.next).toBeNull();
  });
});
