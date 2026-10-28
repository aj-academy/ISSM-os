import { IssmLogo } from "@/components/shared/issm-logo";
import { cn } from "@/lib/utils";

export function BrandMark({
  className,
  product = "College OS",
}: {
  className?: string;
  product?: string;
}) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <IssmLogo variant="sidebar" className="max-h-12" />
      <div>
        <p className="text-sm font-semibold tracking-wide">ISSM College OS</p>
        <p className="text-xs text-muted-foreground">{product}</p>
      </div>
    </div>
  );
}
