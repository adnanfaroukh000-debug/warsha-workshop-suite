import { forwardRef, useId, useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "./input";
import { Button } from "./button";
import { cn } from "@/lib/utils";
import { translate as tr } from "@/lib/language";

export const PasswordInput = forwardRef<
  HTMLInputElement,
  Omit<ComponentProps<typeof Input>, "type"> & { visibilityLabel: string }
>(({ visibilityLabel, id, className, disabled, ...props }, ref) => {
  const generated = useId();
  const inputId = id ?? generated;
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative" dir={props.dir}>
      <Input
        {...props}
        id={inputId}
        ref={ref}
        disabled={disabled}
        type={visible ? "text" : "password"}
        className={cn("pe-12", className)}
      />
      <Button
        type="button"
        size="icon"
        variant="ghost"
        disabled={disabled}
        className="absolute end-0 top-0 h-9 w-10"
        aria-controls={inputId}
        aria-pressed={visible}
        aria-label={`${visible ? tr("إخفاء") : tr("إظهار")} ${visibilityLabel}`}
        onClick={() => setVisible((value) => !value)}
      >
        {visible ? (
          <EyeOff className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Eye className="h-4 w-4" aria-hidden="true" />
        )}
      </Button>
    </div>
  );
});
PasswordInput.displayName = "PasswordInput";
