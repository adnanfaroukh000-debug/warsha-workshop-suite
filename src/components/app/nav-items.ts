import {
  LayoutDashboard,
  Package,
  ReceiptText,
  Warehouse,
  Factory,
  Users,
  ScrollText,
  ListOrdered,
  type LucideIcon,
} from "lucide-react";

import type { AppRole } from "@/lib/warsha-types";

export type NavItem = {
  to: "/overview" | "/products" | "/sales" | "/inventory" | "/production" | "/team" | "/audit" | "/price-list";
  label: string;
  icon: LucideIcon;
  /** Roles that see this section (client-side hint; the database enforces access). */
  roles: AppRole[];
};

const ALL: AppRole[] = ["owner", "accountant", "warehouse", "factory"];
const FINANCE: AppRole[] = ["owner", "accountant"];

export const NAV_ITEMS: NavItem[] = [
  { to: "/overview", label: "نظرة عامة", icon: LayoutDashboard, roles: ALL },
  { to: "/products", label: "المنتجات والتكلفة", icon: Package, roles: ALL },
  { to: "/price-list", label: "قائمة الأسعار", icon: ListOrdered, roles: FINANCE },
  { to: "/sales", label: "المبيعات", icon: ReceiptText, roles: FINANCE },
  { to: "/inventory", label: "المخزون", icon: Warehouse, roles: ALL },
  { to: "/production", label: "الإنتاج", icon: Factory, roles: ALL },
  { to: "/team", label: "الفريق والصلاحيات", icon: Users, roles: ["owner"] },
  { to: "/audit", label: "سجل التدقيق", icon: ScrollText, roles: ["owner"] },
];

export function navForRole(role: AppRole | null): NavItem[] {
  if (!role) return [];
  return NAV_ITEMS.filter((item) => item.roles.includes(role));
}
