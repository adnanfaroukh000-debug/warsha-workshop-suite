import {
  Banknote,
  Boxes,
  ContactRound,
  FolderOpen,
  Gauge,
  LayoutDashboard,
  Package,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { AppRole } from "@/lib/warsha-types";

export type SectionPath =
  | "/customers"
  | "/suppliers"
  | "/purchases"
  | "/treasury"
  | "/selling"
  | "/administration";
type Destination =
  | SectionPath
  | "/owner-dashboard"
  | "/team"
  | "/projects"
  | "/cost-materials"
  | "/price-list"
  | "/inventory"
  | "/production"
  | "/overview";
type NavItem = {
  to: Destination;
  label: string;
  icon: LucideIcon;
  roles: AppRole[];
};

const FINANCE: AppRole[] = ["owner", "accountant"];
export const NAV_ITEMS: NavItem[] = [
  {
    to: "/owner-dashboard",
    label: "لوحة المالك",
    icon: Gauge,
    roles: ["owner"],
  },
  { to: "/team", label: "الفريق", icon: Users, roles: ["owner", "admin"] },
  { to: "/customers", label: "العملاء", icon: ContactRound, roles: ["owner"] },
  {
    to: "/projects",
    label: "المشاريع",
    icon: FolderOpen,
    roles: [...FINANCE, "manager"],
  },
  { to: "/suppliers", label: "الموردين", icon: Truck, roles: FINANCE },
  { to: "/cost-materials", label: "الخامات", icon: Boxes, roles: FINANCE },
  { to: "/price-list", label: "المنتجات", icon: Package, roles: FINANCE },
  { to: "/purchases", label: "المشتريات", icon: ShoppingCart, roles: FINANCE },
  { to: "/treasury", label: "الخزنة", icon: Banknote, roles: FINANCE },
  { to: "/selling", label: "البيع", icon: ShoppingBag, roles: FINANCE },
  {
    to: "/administration",
    label: "الإدارة",
    icon: Settings,
    roles: ["owner", "admin", "accountant", "auditor"],
  },
  {
    to: "/overview",
    label: "نظرة عامة",
    icon: LayoutDashboard,
    roles: ["viewer", "manager", "warehouse", "factory"],
  },
];

export function navForRole(role: AppRole | null) {
  if (
    import.meta.env.MODE === "warsha-isolated" &&
    (role === "warehouse" || role === "factory")
  ) {
    const workshop: NavItem =
      role === "warehouse"
        ? { to: "/inventory", label: "المخزن", icon: Boxes, roles: [role] }
        : {
            to: "/production",
            label: "أوامر التشغيل",
            icon: Package,
            roles: [role],
          };
    return [workshop, ...NAV_ITEMS.filter((item) => item.roles.includes(role))];
  }
  return role ? NAV_ITEMS.filter((item) => item.roles.includes(role)) : [];
}
