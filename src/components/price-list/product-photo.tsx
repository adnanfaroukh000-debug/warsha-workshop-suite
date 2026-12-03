import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { translate as tr } from "@/lib/language";

export function ProductPhoto({
  src,
  name,
  className,
}: {
  src: string;
  name: string;
  className: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [dimensions, setDimensions] = useState<{
    width: number;
    height: number;
  } | null>(null);
  return (
    <Dialog onOpenChange={() => setExpanded(false)}>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label={tr("تكبير صورة {0}", name)}
          className="inline-flex min-h-11 min-w-11 shrink-0 cursor-zoom-in items-center justify-center rounded focus-visible:outline-2 focus-visible:outline-ring"
        >
          <img src={src} alt={name} className={className} />
        </button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="w-[calc(100%_-_1.5rem)] max-w-4xl max-h-[95dvh] gap-2 overflow-y-auto rounded-lg p-3 sm:p-5 [&>button]:flex [&>button]:size-11 [&>button]:items-center [&>button]:justify-center [&>button]:end-2 [&>button]:top-2"
      >
        <DialogTitle className="break-words py-2 pe-12">{name}</DialogTitle>
        <div className="grid min-w-0 place-items-center">
          <img
            src={src}
            alt={name}
            onLoad={({ currentTarget }) =>
              setDimensions({
                width: currentTarget.naturalWidth,
                height: currentTarget.naturalHeight,
              })
            }
            className={
              expanded
                ? "h-[min(65dvh,680px)] w-full object-contain"
                : "block h-auto w-auto max-h-[min(65dvh,680px)] max-w-full object-contain"
            }
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {dimensions && (
            <span className="text-xs text-muted-foreground">
              {tr(
                "أبعاد الصورة الأصلية: {0} × {1} بكسل",
                dimensions.width,
                dimensions.height,
              )}
            </span>
          )}
          <Button
            type="button"
            variant="outline"
            aria-pressed={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            {tr(expanded ? "العودة لحجم العرض الطبيعي" : "ملء مساحة العرض")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
