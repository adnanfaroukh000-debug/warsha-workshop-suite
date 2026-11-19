import {
  LayoutDashboard,
  Package,
  ReceiptText,
  Warehouse,
  Factory,
  Users,
  ScrollText,
  ListOrdered,
  FolderOpen,
  Landmark,
  type LucideIcon,
} from "lucide-react";

import type { AppRole } from "@/lib/warsha-types";

export type NavItem = {
  to: "/overview" | "/products" | "/sales" | "/inventory" | "/production" | "/team" | "/audit" | "/price-list" | "/cost-materials" | "/price-changes" | "/projects" | "/jotun-account";
  label: string;
  icon: LucideIcon;
  /** Roles that see this section (client-side hint; the database enforces access). */
  roles: AppRole[];
};

const ALL: AppRole[] = ["owner", "accountant", "warehouse", "factory"];
const FINANCE: AppRole[] = ["owner", "accountant"];

export const NAV_ITEMS: NavItem[] = [
  { to: "/overview", label: "نظرة عامة", icon: LayoutDashboard, roles: ALL },
  { to: "/price-list", label: "القطع والأسعار والتكلفة", icon: ListOrdered, roles: FINANCE },
  { to: "/cost-materials", label: "دليل تكلفة الخامات", icon: Package, roles: FINANCE },
  { to: "/price-changes", label: "سجل تغيّر الأسعار", icon: ReceiptText, roles: FINANCE },
  { to: "/projects", label: "مشاريع", icon: FolderOpen, roles: FINANCE },
  { to: "/jotun-account", label: "حساب جوتن", icon: Landmark, roles: FINANCE },
  { to: "/team", label: "الفريق والصلاحيات", icon: Users, roles: ["owner"] },
  { to: "/audit", label: "سجل التدقيق", icon: ScrollText, roles: ["owner"] },
];

export function navForRole(role: AppRole | null): NavItem[] {
  if (!role) return [];
  return NAV_ITEMS.filter((item) => item.roles.includes(role));
}
