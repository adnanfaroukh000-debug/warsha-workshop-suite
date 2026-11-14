import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Calculator } from "lucide-react";
import { Button } from "@/components/ui/button";
/** The old standalone profit calculator is retired; detailed company recipes replace it. */
export function CostCalculatorDialog({ trigger }: { trigger?: ReactNode }) {
  return (
    <Button asChild variant="outline">
      <Link to="/price-list">
        {trigger ?? (
          <>
            <Calculator className="h-4 w-4" />
            تفاصيل تكلفة القطع
          </>
        )}
      </Link>
    </Button>
  );
}
