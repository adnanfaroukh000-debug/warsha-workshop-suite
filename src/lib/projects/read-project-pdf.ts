import { getDocument, GlobalWorkerOptions, OPS } from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PDF_LIMITS } from "@/lib/pdf-import/schema";
import type { Worker } from "tesseract.js";

async function startOcr(signal: AbortSignal) {
  const [
    { createWorker, OEM },
    { default: workerPath },
    { default: corePath },
  ] = await Promise.all([
    import("tesseract.js"),
    import("tesseract.js/dist/worker.min.js?url"),
    import("tesseract.js-core/tesseract-core-lstm.wasm.js?url"),
  ]);
  signal.throwIfAborted();
  return createWorker("eng+ara", OEM.LSTM_ONLY, {
    workerPath,
    corePath,
    langPath: new URL("/project-ocr/", location.origin).href,
    workerBlobURL: false,
    cacheMethod: "none",
    errorHandler: () => {},
  });
}

export async function readProjectPdf(
  file: File,
  signal: AbortSignal,
  progress: (page: number, total: number) => void,
) {
  if (!file.size || file.size > PDF_LIMITS.bytes)
    throw new Error("اختر ملف PDF حجمه حتى ٨ ميجابايت.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes("%PDF-"))
    throw new Error("اختر ملف PDF سليمًا.");
  signal.throwIfAborted();
  GlobalWorkerOptions.workerSrc = pdfWorker;
  const loading = getDocument({
    data: bytes,
    useSystemFonts: true,
    useWasm: false,
    maxImageSize: 24_000_000,
  });
  let worker: Worker | undefined;
  const stop = () => {
    void loading.destroy().catch(() => {});
    if (worker) {
      void worker.terminate();
      worker = undefined;
    }
  };
  signal.addEventListener("abort", stop, { once: true });
  try {
    const pdf = await loading.promise;
    if (pdf.numPages > PDF_LIMITS.pages)
      throw new Error("الحد الأقصى 20 صفحة.");
    const pages: string[] = [];
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
      signal.throwIfAborted();
      progress(pageNo, pdf.numPages);
      const page = await pdf.getPage(pageNo);
      const content = await page.getTextContent();
      let text = content.items
        .map((item) =>
          "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "",
        )
        .join("")
        .trim();
      const sparseScan =
        text.length > 0 &&
        text.length < 32 &&
        (await page.getOperatorList()).fnArray.some(
          (op) =>
            op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject,
        );
      if (!text || sparseScan) {
        worker ??= await startOcr(signal);
        signal.throwIfAborted();
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({
          scale: Math.min(2.5, 2200 / Math.max(base.width, base.height)),
        });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({ viewport, canvas }).promise;
        const recognized = (await worker.recognize(canvas)).data.text.trim();
        if (recognized) text = recognized;
        canvas.width = canvas.height = 0;
      }
      pages.push(text);
      page.cleanup();
    }
    const text = pages.join("\n\n").trim();
    if (!text) throw new Error("لم يظهر نص مقروء في الملف.");
    return pages;
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
  }
}
