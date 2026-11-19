import { externalSupabase } from "@/integrations/external/client";
import { safeError } from "@/lib/safe-errors";
import { parsePreview, parseRevision, parseSummary, type PayloadLine, type SupplierKey } from "./model";

export const projectsKey = (company: string, ...rest: (string | number)[]) => ["projects", company, ...rest] as const;
async function rpc(name: string, args: Record<string, unknown>, signal?: AbortSignal) {
  let q = externalSupabase.rpc(name, args); if (signal) q = q.abortSignal(signal);
  const { data, error } = await q; if (error) throw safeError(error); return data as unknown;
}
export async function listProjects(company: string, signal?: AbortSignal) {
  const d = await rpc("list_projects", { _company: company, _limit: 100 }, signal);
  if (!Array.isArray(d)) throw new Error("تعذّر تأكيد قائمة المشاريع"); return d.map(parseSummary);
}
export async function getProjectRevision(company: string, project: string, version: number | null, signal?: AbortSignal) {
  return parseRevision(await rpc("get_project_revision", { _company: company, _project: project, _version: version }, signal), company, project);
}
export async function previewProject(company: string, lines: PayloadLine[], signal?: AbortSignal) {
  return parsePreview(await rpc("preview_project", { _company: company, _lines: lines }, signal), company);
}
export type SaveRequest = { company: string; project: string; expectedVersion: number; requestId: string; name: string; notes: string | null; supplier: SupplierKey; lines: PayloadLine[]; fingerprint: string };
export async function saveProjectRevision(r: SaveRequest) {
  const d = await rpc("save_project_revision", { _company: r.company, _project: r.project, _expected_version: r.expectedVersion, _request: r.requestId, _name: r.name, _notes: r.notes, _supplier: r.supplier, _lines: r.lines, _fingerprint: r.fingerprint });
  const rev = parseRevision(d, r.company, r.project);
  if (rev.version !== r.expectedVersion + 1 || rev.fingerprint !== r.fingerprint) throw new Error("لم نؤكد الإصدار المحفوظ؛ حدّث القائمة قبل إعادة المحاولة");
  return rev;
}
