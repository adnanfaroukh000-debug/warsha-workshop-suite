import { Input } from "@/components/ui/input";
import { translate as tr } from "@/lib/language";

export function ListSearch({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Input
      type="search"
      aria-label={tr(label)}
      placeholder={tr(label)}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="my-2 w-full min-w-0 max-w-md bg-background text-foreground print:hidden"
    />
  );
}
