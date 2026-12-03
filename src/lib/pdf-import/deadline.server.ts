export const PDF_DEADLINES = {
  auth: 30_000,
  body: 60_000,
  parse: 30_000,
  headers: 120_000,
  output: 300_000,
} as const;
export class AnalysisFailure extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
/** One request-owned abort scope; every stage checks disconnects before starting work. */
export function analysisLifecycle(request: Request) {
  const controller = new AbortController();
  const disconnect = () =>
    controller.abort(new AnalysisFailure(499, "أُلغي الطلب؛ لم تُحفظ أسعار."));
  request.signal.addEventListener("abort", disconnect, { once: true });
  if (request.signal.aborted) disconnect();
  const check = () => {
    if (controller.signal.aborted) throw controller.signal.reason;
  };
  async function run<T>(
    work: () => PromiseLike<T>,
    ms: number,
    status: number,
    message: string,
  ): Promise<T> {
    check();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let aborted: () => void = () => {};
    const cancelled = new Promise<never>((_, reject) => {
      aborted = () => reject(controller.signal.reason);
      controller.signal.addEventListener("abort", aborted, { once: true });
      timer = setTimeout(
        () => controller.abort(new AnalysisFailure(status, message)),
        ms,
      );
    });
    try {
      return await Promise.race([
        Promise.resolve().then(() => {
          check();
          return work();
        }),
        cancelled,
      ]);
    } finally {
      clearTimeout(timer);
      controller.signal.removeEventListener("abort", aborted);
    }
  }
  return {
    signal: controller.signal,
    check,
    run,
    cancel: disconnect,
    cleanup: () => request.signal.removeEventListener("abort", disconnect),
  };
}
