import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type IssmLoaderVariant =
  | "page"
  | "route"
  | "section"
  | "inline"
  | "button"
  | "table"
  | "skeleton"
  | "blocking";

const skeletonClass = "issm-adm-skeleton";

export function IssmSpinner({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-block size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent text-[var(--issm-brand)] motion-reduce:animate-none",
        className,
      )}
      aria-hidden
    />
  );
}

export function IssmPendingLabel({
  pending,
  label = "Working…",
  children,
}: {
  pending?: boolean;
  label?: string;
  children?: ReactNode;
}) {
  if (!pending) return <>{children}</>;
  return (
    <>
      <IssmSpinner className="text-current" />
      <span>{label}</span>
    </>
  );
}

function SkeletonBar({ className }: { className?: string }) {
  return <span className={cn(skeletonClass, "block", className)} aria-hidden />;
}

/**
 * One ISSM loading treatment. Route and table variants keep surrounding layout.
 * Blocking is for a positioned parent during a save or delete, not for background refresh.
 */
export function IssmLoader({
  variant = "inline",
  label = "Loading",
  className,
  rows = 5,
}: {
  variant?: IssmLoaderVariant;
  label?: string;
  className?: string;
  rows?: number;
}) {
  if (variant === "button") {
    return <IssmSpinner className={cn("text-current", className)} />;
  }

  if (variant === "inline") {
    return (
      <span className={cn("inline-flex items-center gap-2 text-sm text-[var(--issm-muted)]", className)} role="status" aria-live="polite">
        <IssmSpinner />
        <span>{label}</span>
      </span>
    );
  }

  if (variant === "skeleton" || variant === "table") {
    return (
      <div className={cn("space-y-2", className)} role="status" aria-busy="true" aria-label={label}>
        {variant === "table" ? <SkeletonBar className="h-8 w-full" /> : null}
        {Array.from({ length: rows }).map((_, index) => (
          <SkeletonBar key={index} className="h-6 w-full" />
        ))}
        <span className="sr-only">{label}</span>
      </div>
    );
  }

  const body = (
    <div className="flex flex-col items-center gap-3 text-center">
      <IssmSpinner className="size-6 border-[3px]" />
      <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">{label}</p>
    </div>
  );

  if (variant === "blocking") {
    return (
      <div
        className={cn(
          "absolute inset-0 z-20 flex items-center justify-center bg-white/80 p-4",
          className,
        )}
        role="status"
        aria-live="polite"
        aria-busy="true"
      >
        {body}
      </div>
    );
  }

  if (variant === "section") {
    return (
      <div
        className={cn(
          "rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] px-4 py-6",
          className,
        )}
        role="status"
        aria-live="polite"
        aria-busy="true"
      >
        {body}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex items-center justify-center p-6",
        variant === "page" ? "min-h-screen" : "min-h-[40vh]",
        className,
      )}
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={label}
    >
      {body}
    </div>
  );
}
