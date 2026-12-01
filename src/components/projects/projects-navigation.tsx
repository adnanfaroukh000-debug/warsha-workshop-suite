import { Link } from "@tanstack/react-router";
import { FolderOpen, Landmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { translate as tr, useLanguage } from "@/lib/language";

export function ProjectsNavigation({
  active,
  showJotun = true,
}: {
  active: "projects" | "jotun";
  showJotun?: boolean;
}) {
  useLanguage();
  return (
    <nav aria-label={tr("أقسام المشاريع")} className="flex flex-wrap gap-2">
      <Button
        asChild
        variant={active === "projects" ? "default" : "outline"}
        className="min-h-11"
      >
        <Link
          to="/projects"
          search={{}}
          activeOptions={{ exact: true, includeSearch: false }}
          aria-current={active === "projects" ? "page" : undefined}
        >
          <FolderOpen className="h-4 w-4" aria-hidden="true" />
          {tr("المشاريع")}
        </Link>
      </Button>
      {showJotun && (
        <Button
          asChild
          variant={active === "jotun" ? "default" : "outline"}
          className="min-h-11"
        >
          <Link
            to="/projects/jotun-account"
            activeOptions={{ exact: true }}
            aria-current={active === "jotun" ? "page" : undefined}
          >
            <Landmark className="h-4 w-4" aria-hidden="true" />
            {tr("حساب جوتن")}
          </Link>
        </Button>
      )}
    </nav>
  );
}
