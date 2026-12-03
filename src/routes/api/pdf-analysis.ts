import { createFileRoute } from "@tanstack/react-router";
import { handlePdfAnalysis } from "@/lib/pdf-import/analyze.server";
export const Route = createFileRoute("/api/pdf-analysis")({
  server: { handlers: { POST: ({ request }) => handlePdfAnalysis(request) } },
});
