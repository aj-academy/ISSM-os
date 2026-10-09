import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function MetricCard({
  label,
  value,
  hint,
  href,
  compact = false,
}: {
  label: string;
  value: string | number;
  hint?: string;
  href?: string;
  compact?: boolean;
}) {
  const card = (
    <Card
      className={cn(
        href ? "transition-colors hover:bg-secondary/40" : undefined,
        compact && "shadow-none",
      )}
    >
      <CardHeader className={cn(compact ? "space-y-1 p-4 pb-4" : "pb-2")}>
        <CardDescription className={compact ? "text-sm" : undefined}>{label}</CardDescription>
        <CardTitle className={cn("tabular-nums", compact ? "text-2xl" : "text-3xl")}>{value}</CardTitle>
      </CardHeader>
      {!compact && hint ? (
        <CardContent>
          <p className="text-sm text-muted-foreground">{hint}</p>
        </CardContent>
      ) : null}
    </Card>
  );

  if (!href) {
    return card;
  }
  return (
    <Link href={href} className="block cursor-pointer">
      {card}
    </Link>
  );
}
