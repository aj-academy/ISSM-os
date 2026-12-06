"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Progress loader for Admissions dashboard + bulk upload.
 * Use determinate `value` (0–100) for realtime import progress; omit for indeterminate page load.
 */
export function AdmissionsProgressLoader({
  label = "Loading…",
  detail,
  value,
  fullScreen = false,
  tone = "green",
  align = "center",
  className,
}: {
  label?: string;
  detail?: string;
  /** When set, shows realtime percent fill. When omitted, plays an indeterminate sweep. */
  value?: number;
  fullScreen?: boolean;
  /** Dashboard uses brand/pink; import flows keep green. */
  tone?: "green" | "brand";
  align?: "center" | "start";
  className?: string;
}) {
  const determinate = typeof value === "number" && Number.isFinite(value);
  const dashboard = tone === "brand";
  const tracking = useSteppedLoadPercent(dashboard && !determinate);
  const clamped = determinate ? Math.max(0, Math.min(100, value)) : tracking;
  const percentLabel = determinate || dashboard ? `${Math.round(clamped)}%` : undefined;
  const centered = align !== "start";

  return (
    <div
      className={cn(
        "flex w-full flex-col gap-2.5 px-4",
        centered ? "items-center justify-center text-center" : "items-start justify-start text-left",
        fullScreen && dashboard && centered
          ? "issm-adm-progress-stage"
          : fullScreen
            ? centered
              ? "min-h-[min(18rem,42dvh)] py-10 sm:min-h-[min(22rem,46dvh)]"
              : "min-h-0 py-4"
            : centered
              ? "py-8"
              : "py-4",
        className,
      )}
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={percentLabel ? `${label} ${percentLabel}` : label}
    >
      <p className="m-0 text-[length:var(--issm-adm-body)] font-semibold text-[var(--issm-ink)]">
        {label}
        {percentLabel ? (
          <span
            className={cn(
              "ml-2 tabular-nums",
              tone === "brand" ? "text-[var(--issm-brand)]" : "text-[var(--issm-green,#12805c)]",
            )}
          >
            {percentLabel}
          </span>
        ) : null}
      </p>
      <div
        className={cn(
          "issm-adm-progress-track w-full",
          dashboard ? "max-w-[22rem]" : "max-w-[12.5rem] sm:max-w-[14rem]",
        )}
        data-size={dashboard ? "xl" : "md"}
        data-tone={dashboard ? "brand" : undefined}
        data-variant={dashboard ? "dashboard" : undefined}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={determinate || dashboard ? Math.round(clamped) : undefined}
      >
        {dashboard ? <span className="issm-adm-progress-ticks" aria-hidden /> : null}
        {determinate || dashboard ? (
          <div
            className="issm-adm-progress-fill"
            data-tone={dashboard ? "brand" : undefined}
            style={{ width: `${clamped}%` }}
          />
        ) : (
          <div
            className="issm-adm-progress-indeterminate"
            data-tone={dashboard ? "brand" : undefined}
          />
        )}
      </div>
      {detail ? (
        <p className="m-0 max-w-sm text-[length:var(--issm-adm-meta)] text-[var(--issm-muted)]">
          {detail}
        </p>
      ) : null}
    </div>
  );
}

/** Dashboard load advances 10, 20, 30… and holds at 90 until the page replaces this loader. */
function useSteppedLoadPercent(active: boolean) {
  const [percent, setPercent] = useState(10);
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      setPercent((current) => (current >= 90 ? 90 : current + 10));
    }, 450);
    return () => window.clearInterval(timer);
  }, [active]);
  return active ? percent : 0;
}
