import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Calculator } from "lucide-react";
import { Button } from "@/components/ui/button";
import { translate as tr, useLanguage } from "@/lib/language";

/** The old standalone profit calculator is retired; detailed company recipes replace it. */
export function CostCalculatorDialog({ trigger }: { trigger?: ReactNode }) {
  useLanguage();
  return (
    <Button asChild variant="outline">
      <Link to="/price-list">
        {trigger ?? (
          <>
            <Calculator className="h-4 w-4" />
            {tr("تفاصيل تكلفة القطع")}
          </>
        )}
      </Link>
    </Button>
  );
}
