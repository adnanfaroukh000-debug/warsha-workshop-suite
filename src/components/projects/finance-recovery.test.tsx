import { StrictMode } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { SessionProvider, useSession } from "@/lib/session";
import { bootstrapSession } from "@/lib/warsha-api";
import { heartbeat } from "@/lib/team-activity";
import { externalSupabase } from "@/integrations/external/client";
import { PieceReportView } from "./cost-report";
import * as sheets from "@/lib/projects/report-sheets";
import { financeAccess } from "@/lib/projects/finance-access";

vi.mock("@/integrations/external/client", () => ({
  externalSupabase: {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: { user: { id: "u" } } },
      })),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
      signOut: vi.fn(async () => ({ error: null })),
    },
    rpc: vi.fn(),
  },
}));
vi.mock("@/lib/warsha-api", () => ({ bootstrapSession: vi.fn() }));
vi.mock("@/lib/team-activity", () => ({ heartbeat: vi.fn() }));
const boot = {
  email_verified: true,
  email: "synthetic@fixture.invalid",
  memberships: [
    {
      company_id: "c",
      company_name: "Synthetic",
      is_demo: false,
      role: "owner" as const,
      preview_role: null,
      effective_role: "owner" as const,
      membership_revision: "v1",
    },
  ],
};
const report = (amount = 12550) => ({
  company_id: "c",
  item_key: 1,
  name: "Synthetic piece",
  observed_at: "2026-11-20T09:00:00Z",
  selling_piastres: amount,
  selling_version: 1,
  selling_basis: "override",
  selling_updated_at: "2026-11-20T09:00:00Z",
  recipe: null,
  declared: null,
});
const refusal = {
  code: "P0001",
  hint: "FORBIDDEN",
  message: "synthetic refusal",
};
let deny = false;
let download: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.clearAllMocks();
  deny = false;
  vi.mocked(bootstrapSession).mockResolvedValue(boot);
  vi.mocked(heartbeat).mockResolvedValue({
    company_id: "c",
    user_id: "u",
    role: "owner",
    effective_role: "owner",
    membership_revision: "v1",
    server_time: "",
  });
  vi.mocked(externalSupabase.rpc).mockImplementation(
    () =>
      ({
        abortSignal: async () =>
          deny
            ? { data: null, error: refusal }
            : { data: report(), error: null },
      }) as never,
  );
  download = vi.spyOn(sheets, "downloadBlob").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
function ReadyReport() {
  const s = useSession();
  return (
    <>
      {s.accessDenied && (
        <button onClick={() => void s.refresh()}>إعادة التحقق</button>
      )}
      {s.status === "ready" && (
        <PieceReportView companyId="c" companyName="Synthetic" itemKey={1} />
      )}
    </>
  );
}
function view(strict = false) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const body = (
    <QueryClientProvider client={qc}>
      <SessionProvider>
        <ReadyReport />
      </SessionProvider>
    </QueryClientProvider>
  );
  render(strict ? <StrictMode>{body}</StrictMode> : body);
  return qc;
}
async function denyRefresh(qc: QueryClient) {
  deny = true;
  await act(async () => {
    await qc.refetchQueries({ queryKey: ["piece-cost-report"] });
  });
  await screen.findByRole("button", { name: "إعادة التحقق" });
  expect(screen.queryByText("Synthetic piece")).toBeNull();
  expect(screen.queryByRole("button", { name: "تنزيل Excel" })).toBeNull();
}
async function blobBytes(blob: Blob) {
  return new Uint8Array(
    await new Promise<ArrayBuffer>((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok(r.result as ArrayBuffer);
      r.onerror = no;
      r.readAsArrayBuffer(blob);
    }),
  );
}

it.each([false, true])(
  "same-identity recovery requires a fresh successful report; new real XLSX downloads (StrictMode=%s)",
  async (strict) => {
    const qc = view(strict);
    await screen.findByText("Synthetic piece");
    const before = vi.mocked(bootstrapSession).mock.calls.length;
    await denyRefresh(qc);
    expect(vi.mocked(bootstrapSession).mock.calls.length).toBe(before + 1);
    // Bootstrap alone cannot restore old values while the actual protected read still refuses.
    await act(async () => {
      await qc.refetchQueries({ queryKey: ["piece-cost-report"] });
    });
    expect(screen.queryByText("Synthetic piece")).toBeNull();
    expect(vi.mocked(bootstrapSession).mock.calls.length).toBe(before + 1);
    deny = false;
    vi.mocked(externalSupabase.rpc).mockImplementation(
      () =>
        ({
          abortSignal: async () => ({ data: report(21001), error: null }),
        }) as never,
    );
    fireEvent.click(screen.getByRole("button", { name: "إعادة التحقق" }));
    await screen.findByText("210.01 ج.م");
    fireEvent.click(screen.getByRole("button", { name: "تنزيل Excel" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const blob = download.mock.calls[0]?.[0];
    expect(blob).toBeInstanceOf(Blob);
    if (!(blob instanceof Blob)) throw new Error("Missing workbook");
    const files = unzipSync(await blobBytes(blob));
    const xmlBytes = files["xl/worksheets/sheet1.xml"];
    if (!xmlBytes) throw new Error("Missing worksheet");
    const xml = strFromU8(xmlBytes);
    expect(xml).toMatch(/<c (?![^>]*t=")[^>]*><v>210\.01<\/v>/);
    expect(xml).not.toContain("<f>");
    expect(Object.keys(files).some((k) => k.includes("externalLink"))).toBe(
      false,
    );
  },
);

it("pre-denial async XLSX never downloads even after the same identity recovers", async () => {
  const qc = view();
  await screen.findByText("Synthetic piece");
  const actual = sheets.sheetToXlsxBlob;
  let release: ((b: Blob) => void) | undefined;
  vi.spyOn(sheets, "sheetToXlsxBlob").mockImplementationOnce(
    () =>
      new Promise((r) => {
        release = r;
      }),
  );
  fireEvent.click(screen.getByRole("button", { name: "تنزيل Excel" }));
  await waitFor(() => expect(release).toBeTypeOf("function"));
  const old = financeAccess(qc).token();
  await denyRefresh(qc);
  expect(financeAccess(qc).isCurrent(old)).toBe(false);
  deny = false;
  fireEvent.click(screen.getByRole("button", { name: "إعادة التحقق" }));
  await screen.findByText("Synthetic piece");
  expect(financeAccess(qc).isCurrent(old)).toBe(false);
  const oldBlob = await actual(
    sheets.pieceSheet(report() as never, "Synthetic"),
    "old",
  );
  await act(async () => {
    release?.(oldBlob);
  });
  expect(download).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "تنزيل Excel" }));
  await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
});

it("membership revision recovery still needs a new authorized report, never cached or pre-denial data", async () => {
  const qc = view();
  await screen.findByText("Synthetic piece");
  const old = financeAccess(qc).token();
  await denyRefresh(qc);
  vi.mocked(bootstrapSession).mockResolvedValue({
    ...boot,
    memberships: boot.memberships.map((m) => ({
      ...m,
      membership_revision: "v2",
    })),
  });
  vi.mocked(heartbeat).mockResolvedValue({
    company_id: "c",
    user_id: "u",
    role: "owner",
    effective_role: "owner",
    membership_revision: "v2",
    server_time: "",
  });
  fireEvent.click(screen.getByRole("button", { name: "إعادة التحقق" }));
  await screen.findByRole("button", { name: "إعادة التحقق" });
  expect(screen.queryByText("Synthetic piece")).toBeNull();
  expect(financeAccess(qc).isCurrent(old)).toBe(false);
  deny = false;
  fireEvent.click(screen.getByRole("button", { name: "إعادة التحقق" }));
  await screen.findByText("Synthetic piece");
  expect(financeAccess(qc).isCurrent(old)).toBe(false);
});
