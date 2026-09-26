import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type TimelineItem = {
  id: string;
  title: string;
  detail?: string;
  meta?: string;
  tone?: "neutral" | "success" | "warning" | "danger";
};

export function AdmissionsTimeline({
  items,
  empty,
  className,
}: {
  items: TimelineItem[];
  empty?: ReactNode;
  className?: string;
}) {
  if (items.length === 0) {
    return (
      <div className={cn("text-sm text-[var(--issm-muted)]", className)}>
        {empty ?? "No activity yet."}
      </div>
    );
  }

  return (
    <ol className={cn("relative m-0 space-y-0 border-l border-[var(--issm-line)] pl-4", className)}>
      {items.map((item) => (
        <li key={item.id} className="relative pb-4 last:pb-0">
          <span
            className={cn(
              "absolute -left-[1.15rem] top-1 h-2.5 w-2.5 rounded-full border-2 border-white",
              item.tone === "success"
                ? "bg-[var(--issm-green)]"
                : item.tone === "warning"
                  ? "bg-[var(--issm-amber)]"
                  : item.tone === "danger"
                    ? "bg-[var(--issm-danger)]"
                    : "bg-[var(--issm-navy)]",
            )}
            aria-hidden
          />
          <p className="m-0 text-[12px] font-semibold text-[var(--issm-ink)]">{item.title}</p>
          {item.detail ? (
            <p className="m-0 mt-0.5 text-[12px] text-[var(--issm-muted)]">{item.detail}</p>
          ) : null}
          {item.meta ? (
            <p className="m-0 mt-1 text-[10px] uppercase tracking-wide text-[var(--issm-muted)]">
              {item.meta}
            </p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
