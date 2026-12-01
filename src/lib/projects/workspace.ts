import type { ProjectDraft } from "./model";

export const isolatedProjects = import.meta.env.MODE === "warsha-isolated";
export const projectStages = [
  "تحت التسعير",
  "قيد التصنيع",
  "جاهز للتسليم",
  "تم التسليم",
] as const;
export type SavedDraft = {
  id: string;
  parentId: string | null;
  initial: ProjectDraft;
  baseVersion: 0;
};

export function draftStorage(company: string, user: string) {
  const key = "warsha:preview:project-drafts:" + company + ":" + user;
  function list(): SavedDraft[] {
    if (!isolatedProjects || !user) return [];
    return JSON.parse(sessionStorage.getItem(key) ?? "[]");
  }
  return {
    list,
    save(row: SavedDraft) {
      sessionStorage.setItem(
        key,
        JSON.stringify([row, ...list().filter((d) => d.id !== row.id)]),
      );
    },
    remove(id: string) {
      sessionStorage.setItem(
        key,
        JSON.stringify(list().filter((d) => d.id !== id)),
      );
    },
  };
}

export function searchText(value = "") {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .trim()
    .replace(/\s+/g, " ");
}

export function matchesSearch(
  query: string,
  ...fields: (string | null | undefined)[]
) {
  return searchText(fields.join(" ")).includes(searchText(query));
}

export function dueThisWeek(date: string | undefined, now = new Date()) {
  if (!date) return false;
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const start = new Date(today + "T00:00:00Z");
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 1) % 7));
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  return (
    date >= start.toISOString().slice(0, 10) &&
    date <= end.toISOString().slice(0, 10)
  );
}
