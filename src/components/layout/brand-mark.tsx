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
      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-sm font-semibold text-primary-foreground">
        ISSM
      </div>
      <div>
        <p className="text-sm font-semibold tracking-wide">ISSM College OS</p>
        <p className="text-xs text-muted-foreground">{product}</p>
      </div>
    </div>
  );
}
