import {
  LayoutDashboard,
  Package,
  ReceiptText,
  Warehouse,
  Factory,
  Users,
  ScrollText,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  to: "/" | "/products" | "/sales" | "/inventory" | "/production" | "/team" | "/audit";
  label: string;
  icon: LucideIcon;
};

export const NAV_ITEMS: NavItem[] = [
  { to: "/", label: "نظرة عامة", icon: LayoutDashboard },
  { to: "/products", label: "المنتجات والتكلفة", icon: Package },
  { to: "/sales", label: "المبيعات", icon: ReceiptText },
  { to: "/inventory", label: "المخزون", icon: Warehouse },
  { to: "/production", label: "الإنتاج", icon: Factory },
  { to: "/team", label: "الفريق والصلاحيات", icon: Users },
  { to: "/audit", label: "سجل التدقيق", icon: ScrollText },
];
