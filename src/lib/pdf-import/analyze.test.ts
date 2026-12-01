import { it, expect, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { handlePdfAnalysis, validatePdf } from "./analyze.server";
it("validates synthetic PDF signature/page count and corrupt input", async () => {
  const d = await PDFDocument.create();
  d.addPage();
  expect(await validatePdf(await d.save())).toBe(1);
  await expect(validatePdf(new Uint8Array([1, 2]))).rejects.toThrow();
  const too = await PDFDocument.create();
  for (let i = 0; i < 21; i++) too.addPage();
  await expect(validatePdf(await too.save())).rejects.toThrow("20");
});
it("CSRF rejected before body read or auth/model spending", async () => {
  const r = new Request("http://localhost/api/pdf-analysis", {
    method: "POST",
    headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
    body: "secret",
  });
  const spy = vi.spyOn(r, "arrayBuffer");
  expect((await handlePdfAnalysis(r)).status).toBe(403);
  expect(spy).not.toHaveBeenCalled();
});
it("no token cannot parse or spend AI", async () => {
  const r = new Request("http://localhost/api/pdf-analysis", {
    method: "POST",
    headers: { origin: "http://localhost", "sec-fetch-site": "same-origin" },
    body: "%PDF-",
  });
  expect((await handlePdfAnalysis(r)).status).toBe(401);
});

const boundary = vi.hoisted(() => ({
  getUser: vi.fn(),
  rpc: vi.fn(),
  model: vi.fn(),
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: { getUser: boundary.getUser },
    rpc: boundary.rpc,
  }),
}));
vi.mock("./responses.server", () => ({
  createResponsesCall: (...args: unknown[]) => boundary.model(...args),
}));
import { beforeEach, afterEach } from "vitest";
import { PDF_DEADLINES } from "./deadline.server";
const company = "11111111-1111-4111-8111-111111111111";
function request(body: BodyInit, signal?: AbortSignal) {
  return new Request("http://localhost/api/pdf-analysis", {
    method: "POST",
    headers: {
      origin: "http://localhost",
      "sec-fetch-site": "same-origin",
      "content-type": "application/pdf",
      "x-warsha-company": company,
      authorization: "Bearer synthetic",
      "x-analysis-request": "22222222-2222-4222-8222-222222222222",
    },
    body,
    signal,
    duplex: "half",
  } as RequestInit);
}
const extraction = {
  currency: "EGP",
  headers_clear: true,
  warnings: [],
  rows: [{ name: "QA Shelf", cost: "0", selling: "0", page: 1, warnings: [] }],
};
let bytes: Uint8Array;
beforeEach(async () => {
  vi.stubEnv("OPENAI_API_KEY", "synthetic-test-only");
  const pdf = await PDFDocument.create();
  pdf.addPage();
  bytes = await pdf.save();
  boundary.getUser.mockResolvedValue({
    data: { user: { id: "qa" } },
    error: null,
  });
  boundary.rpc.mockImplementation(async (name: string) =>
    name === "pdf_import_authorize"
      ? {
          data: { company_id: company, user_id: "qa", role: "owner" },
          error: null,
        }
      : { error: null },
  );
  boundary.model.mockReturnValue({
    headersReady: Promise.resolve(),
    getUpstreamResponse: () => undefined,
    getUpstreamError: () => undefined,
    getRunId: () => undefined,
    result: { output: Promise.resolve(extraction) },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
it.each(["warehouse", "factory", "other-company"])(
  "denies %s before reading bytes or starting model",
  async (role) => {
    boundary.rpc.mockResolvedValue({
      data: {
        company_id: role === "other-company" ? "foreign" : company,
        user_id: "qa",
        role,
      },
      error: null,
    });
    const r = request(new Blob([new Uint8Array(bytes)]));
    const read = vi.spyOn(r.body as ReadableStream, "getReader");
    expect((await handlePdfAnalysis(r)).status).toBe(403);
    expect(read).not.toHaveBeenCalled();
    expect(boundary.model).not.toHaveBeenCalled();
  },
);
it("already disconnected request starts no auth/body/model", async () => {
  const controller = new AbortController();
  controller.abort();
  expect(
    (await handlePdfAnalysis(request("%PDF-", controller.signal))).status,
  ).toBe(499);
  expect(boundary.getUser).not.toHaveBeenCalled();
  expect(boundary.model).not.toHaveBeenCalled();
});
it("disconnect during auth cannot start paid model", async () => {
  let resolve: (v: unknown) => void = () => {};
  boundary.getUser.mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const controller = new AbortController();
  const result = handlePdfAnalysis(request("%PDF-", controller.signal));
  await Promise.resolve();
  controller.abort();
  expect((await result).status).toBe(499);
  resolve({ data: { user: { id: "qa" } } });
  expect(boundary.model).not.toHaveBeenCalled();
});
it("stalled external auth terminates at 30 seconds", async () => {
  vi.useFakeTimers();
  boundary.getUser.mockReturnValue(new Promise(() => {}));
  const result = handlePdfAnalysis(request("%PDF-"));
  await vi.advanceTimersByTimeAsync(PDF_DEADLINES.auth);
  expect((await result).status).toBe(504);
  expect(boundary.model).not.toHaveBeenCalled();
});
it("stalled upload terminates at 60 seconds and cancels reader", async () => {
  vi.useFakeTimers();
  const cancel = vi.fn();
  const body = new ReadableStream({ cancel });
  const result = handlePdfAnalysis(request(body));
  await vi.advanceTimersByTimeAsync(PDF_DEADLINES.body + 1);
  expect((await result).status).toBe(408);
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(boundary.model).not.toHaveBeenCalled();
});
it("stalled PDF parse terminates at 30 seconds before admission or model spending", async () => {
  vi.useFakeTimers();
  const parse = vi
    .spyOn(PDFDocument, "load")
    .mockReturnValue(new Promise(() => {}));
  try {
    const result = handlePdfAnalysis(
      request(new Blob([new Uint8Array(bytes)])),
    );
    await vi.waitFor(() => expect(parse).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(30_000);
    const response = await result;
    expect(response.status).toBe(504);
    expect(await response.json()).toEqual({
      message:
        "انتهت مهلة فحص PDF؛ لم يبدأ التحليل ولم تُحفظ أسعار. حاول لاحقاً.",
    });
    expect(boundary.rpc.mock.calls.map((call) => call[0])).toEqual([
      "pdf_import_authorize",
    ]);
    expect(boundary.model).not.toHaveBeenCalled();
  } finally {
    parse.mockRestore();
  }
});
it("stalled gateway headers terminate and abort upstream without retry", async () => {
  vi.useFakeTimers();
  boundary.model.mockReturnValue({
    headersReady: new Promise(() => {}),
    result: { output: new Promise(() => {}) },
  });
  const result = handlePdfAnalysis(request(new Blob([new Uint8Array(bytes)])));
  await vi.waitFor(() => expect(boundary.model).toHaveBeenCalled());
  await vi.advanceTimersByTimeAsync(PDF_DEADLINES.headers + 100);
  expect((await result).status).toBe(504);
  expect(boundary.model).toHaveBeenCalledTimes(1);
  expect((boundary.model.mock.calls[0]?.[0] as Request).signal.aborted).toBe(
    true,
  );
});
it("stalled model output emits safe 504 and closes stream", async () => {
  vi.useFakeTimers();
  boundary.model.mockReturnValue({
    headersReady: Promise.resolve(),
    getUpstreamResponse: () => undefined,
    getUpstreamError: () => undefined,
    getRunId: () => undefined,
    result: { output: new Promise(() => {}) },
  });
  const response = await handlePdfAnalysis(
    request(new Blob([new Uint8Array(bytes)])),
  );
  const text = response.text();
  await vi.advanceTimersByTimeAsync(PDF_DEADLINES.output);
  expect(await text).toContain('"status":504');
  expect(boundary.model).toHaveBeenCalledTimes(1);
  expect((boundary.model.mock.calls[0]?.[0] as Request).signal.aborted).toBe(
    true,
  );
});
it("post-AI revocation denies returned private extraction", async () => {
  let gate = 0;
  boundary.rpc.mockImplementation(async (name: string) =>
    name === "pdf_import_authorize"
      ? ++gate === 1
        ? {
            data: { company_id: company, user_id: "qa", role: "owner" },
            error: null,
          }
        : { data: null, error: { hint: "FORBIDDEN" } }
      : { error: null },
  );
  const response = await handlePdfAnalysis(
    request(new Blob([new Uint8Array(bytes)])),
  );
  const text = await response.text();
  expect(text).toContain('"status":403');
  expect(text).not.toContain("QA Shelf");
  expect(text).not.toContain('"type":"result"');
});
it("request abort after admission still prevents starting paid model", async () => {
  const controller = new AbortController();
  boundary.rpc.mockImplementation(async (name: string) => {
    if (name === "reserve_pdf_analysis") controller.abort();
    return name === "pdf_import_authorize"
      ? {
          data: { company_id: company, user_id: "qa", role: "owner" },
          error: null,
        }
      : { error: null };
  });
  expect(
    (
      await handlePdfAnalysis(
        request(new Blob([new Uint8Array(bytes)]), controller.signal),
      )
    ).status,
  ).toBe(499);
  expect(boundary.model).not.toHaveBeenCalled();
});
