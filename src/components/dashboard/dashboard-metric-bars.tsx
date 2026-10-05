import Link from "next/link";
import { cn } from "@/lib/utils";

export type DashboardBarItem = {
  label: string;
  value: number;
  href?: string;
};

/** Compact horizontal bar chart for Academics dashboards (no chart library). */
export function DashboardMetricBars({
  title,
  items,
  className,
}: {
  title: string;
  items: DashboardBarItem[];
  className?: string;
}) {
  const max = Math.max(...items.map((item) => item.value), 1);

  return (
    <section className={cn("rounded-md border border-[var(--issm-line)] bg-white p-3", className)}>
      <h2 className="text-[14px] font-semibold text-[var(--issm-ink)]">{title}</h2>
      <ul className="mt-3 space-y-2.5">
        {items.map((item) => {
          const width = `${Math.round((item.value / max) * 100)}%`;
          const bar = (
            <>
              <div className="flex items-center justify-between gap-2 text-[12px]">
                <span className="truncate text-[var(--issm-muted)]">{item.label}</span>
                <span className="shrink-0 font-semibold text-[var(--issm-ink)]">{item.value}</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-[var(--issm-line)]/60">
                <div
                  className="h-full rounded-full bg-[var(--issm-navy)]/80 transition-[width] duration-300"
                  style={{ width }}
                />
              </div>
            </>
          );
          return (
            <li key={item.label}>
              {item.href ? (
                <Link
                  href={item.href}
                  className="block rounded-sm outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--issm-navy)]/30"
                >
                  {bar}
                </Link>
              ) : (
                bar
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
