import { listProjectsInScope, type ProjectCursor } from "./api";
import type { ProjectSummary } from "./model";

/** Read the authorized subtree, paging each level and rejecting repeated project IDs. */
export async function readProjectTree(
  company: string,
  parentId: string | null,
  signal: AbortSignal,
) {
  const seen = new Set(parentId ? [parentId] : []);
  const scopes: (string | null)[] = [parentId];
  const values: ProjectSummary[] = [];
  for (const parent of scopes) {
    let cursor: ProjectCursor | null = null;
    do {
      signal.throwIfAborted();
      const page = await listProjectsInScope(company, parent, cursor, signal);
      for (const item of page.items) {
        if (seen.has(item.id))
          throw new Error("تعذّر تأكيد ترتيب المشاريع. حاول مرة أخرى.");
        seen.add(item.id);
        values.push(item);
        scopes.push(item.id);
      }
      cursor = page.next;
    } while (cursor);
  }
  return values;
}
