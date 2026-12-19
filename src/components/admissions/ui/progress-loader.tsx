"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Progress loader for Admissions dashboard + bulk upload.
 * Brand tone uses the segmented bar; sits in the content area (no card chrome).
 */
export function AdmissionsProgressLoader({
  label = "Loading",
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
  /** Dashboard uses brand segmented bar; import flows keep green. */
  tone?: "green" | "brand";
  align?: "center" | "start";
  className?: string;
}) {
  const determinate = typeof value === "number" && Number.isFinite(value);
  const dashboard = tone === "brand";
  const tracking = useSteppedLoadPercent(dashboard && !determinate);
  const clamped = determinate ? Math.max(0, Math.min(100, value)) : tracking;
  const percentRounded = Math.round(clamped);
  const percentLabel = determinate || dashboard ? `${percentRounded} %` : undefined;
  const centered = align !== "start";
  const loadingCaption = dashboard
    ? `LOADING ${percentRounded} %`
    : percentLabel
      ? `${label} ${percentLabel}`
      : label;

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
      aria-label={loadingCaption}
    >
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
        aria-valuenow={determinate || dashboard ? percentRounded : undefined}
      >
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

      {dashboard ? (
        <p className="issm-adm-progress-pixel-label">{`LOADING ${percentRounded} %`}</p>
      ) : (
        <p className="m-0 text-[length:var(--issm-adm-body)] font-semibold text-[var(--issm-ink)]">
          {label}
          {percentLabel ? (
            <span className="ml-2 tabular-nums text-[var(--issm-green,#12805c)]">{percentLabel}</span>
          ) : null}
        </p>
      )}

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
