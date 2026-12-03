import { createFileRoute } from "@tanstack/react-router";
import { SectionPage } from "@/components/app/section-page";
import { translate as tr } from "@/lib/language";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/administration")({
  head: () => pageHead(tr("الإدارة"), tr("مكتبي")),
  component: () => <SectionPage path="/administration" />,
});
