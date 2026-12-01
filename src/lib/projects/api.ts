import { externalSupabase } from "@/integrations/external/client";
import { safeError } from "@/lib/safe-errors";
import {
  parsePreview,
  parseRevision,
  parseSummary,
  type PayloadLine,
  type SupplierKey,
} from "./model";

export const projectsKey = (company: string, ...rest: (string | number)[]) =>
  ["projects", company, ...rest] as const;
async function rpc(
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
) {
  let q = externalSupabase.rpc(name, args);
  if (signal) q = q.abortSignal(signal);
  const { data, error } = await q;
  if (error) throw safeError(error);
  return data as unknown;
}
export const PROJECT_PAGE = 50;
/** Composite (updated_at, id) cursor; the raw server timestamp string keeps microsecond precision. */
export type ProjectCursor = { at: string; id: string };
export async function listProjects(
  company: string,
  cursor: ProjectCursor | null,
  signal?: AbortSignal,
) {
  return readProjectPage("list_projects", company, cursor, signal);
}
export async function listProjectsInScope(
  company: string,
  parentId: string | null,
  cursor: ProjectCursor | null,
  signal?: AbortSignal,
) {
  return readProjectPage("list_project_scope", company, cursor, signal, {
    _parent: parentId,
  });
}
async function readProjectPage(
  name: string,
  company: string,
  cursor: ProjectCursor | null,
  signal?: AbortSignal,
  scope?: { _parent: string | null },
) {
  const d = await rpc(
    name,
    {
      _company: company,
      _before_at: cursor?.at ?? null,
      _before_id: cursor?.id ?? null,
      _limit: PROJECT_PAGE,
      ...scope,
    },
    signal,
  );
  if (!Array.isArray(d) || d.length > PROJECT_PAGE)
    throw new Error("تعذّر تأكيد قائمة المشاريع");
  const items = d.map(parseSummary);
  const last = d[d.length - 1] as
    { updated_at?: unknown; id?: unknown } | undefined;
  const next: ProjectCursor | null =
    d.length === PROJECT_PAGE &&
    last &&
    typeof last.updated_at === "string" &&
    typeof last.id === "string"
      ? { at: last.updated_at, id: last.id }
      : null;
  return { items, next };
}
export async function getProjectRevision(
  company: string,
  project: string,
  version: number | null,
  signal?: AbortSignal,
) {
  return parseRevision(
    await rpc(
      "get_project_revision",
      { _company: company, _project: project, _version: version },
      signal,
    ),
    company,
    project,
  );
}
export async function previewProject(
  company: string,
  lines: PayloadLine[],
  signal?: AbortSignal,
) {
  return parsePreview(
    await rpc("preview_project", { _company: company, _lines: lines }, signal),
    company,
  );
}
export type SaveRequest = {
  company: string;
  project: string;
  parentId?: string;
  expectedVersion: number;
  requestId: string;
  name: string;
  notes: string | null;
  supplier: SupplierKey;
  lines: PayloadLine[];
  fingerprint: string;
};
export async function saveProjectRevision(r: SaveRequest) {
  const args = {
    _company: r.company,
    _project: r.project,
    _expected_version: r.expectedVersion,
    _request: r.requestId,
    _name: r.name,
    _notes: r.notes,
    _supplier: r.supplier,
    _lines: r.lines,
    _fingerprint: r.fingerprint,
  };
  const d = r.parentId
    ? await rpc("create_subproject_revision", { ...args, _parent: r.parentId })
    : await rpc("save_project_revision", args);
  const rev = parseRevision(d, r.company, r.project);
  if (
    rev.version !== r.expectedVersion + 1 ||
    rev.fingerprint !== r.fingerprint ||
    (r.parentId && rev.parent_project_id !== r.parentId)
  )
    throw new Error("لم نؤكد الإصدار المحفوظ؛ حدّث القائمة قبل إعادة المحاولة");
  return rev;
}
