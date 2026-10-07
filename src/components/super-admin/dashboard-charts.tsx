import { cn } from "@/lib/utils";

export function HorizontalBarList({
  items,
  className,
}: {
  items: Array<{ label: string; value: number; tone?: "brand" | "success" | "warning" | "navy" }>;
  className?: string;
}) {
  const max = Math.max(1, ...items.map((item) => item.value));
  return (
    <ul className={cn("space-y-3", className)} aria-label="Chart values">
      {items.map((item) => {
        const width = Math.round((item.value / max) * 100);
        const fill =
          item.tone === "success"
            ? "bg-[var(--issm-green)]"
            : item.tone === "warning"
              ? "bg-[var(--issm-amber)]"
              : item.tone === "navy"
                ? "bg-[var(--issm-navy)]"
                : "bg-[var(--issm-brand)]";
        return (
          <li key={item.label} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span>{item.label}</span>
              <span className="font-semibold tabular-nums" aria-label={`${item.label}: ${item.value}`}>
                {item.value}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-[var(--issm-line)]/60" aria-hidden>
              <div className={cn("h-full rounded-full transition-all", fill)} style={{ width: `${width}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function KpiCard({
  label,
  value,
  definition,
}: {
  label: string;
  value: number;
  definition: string;
}) {
  return (
    <div
      className="rounded-[10px] border border-border bg-[var(--issm-surface)] px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
      title={definition}
    >
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--issm-ink)]">{value}</p>
      <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{definition}</p>
    </div>
  );
}
