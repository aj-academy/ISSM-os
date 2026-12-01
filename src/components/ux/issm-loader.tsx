import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type IssmLoaderVariant =
  | "page"
  | "route"
  | "section"
  | "inline"
  | "button"
  | "table"
  | "blocking";

/** Explicit brand colors. Module themes must not turn the ring grey. */
const LOADER_RED = "#d91d52";
const LOADER_TRACK = "#f6c9d6";

type RingSize = "page" | "compact";

const RING: Record<RingSize, { outer: number; inner: number; outerWidth: number; innerWidth: number }> = {
  page: { outer: 46, inner: 26, outerWidth: 4, innerWidth: 3 },
  compact: { outer: 16, inner: 9, outerWidth: 2, innerWidth: 1.5 },
};

/**
 * Two arcs: a light-pink track with a red outer arc, and a smaller red inner arc.
 * Page size is 46px. Compact is the same drawing scaled for buttons and inline status.
 */
export function IssmSpinner({ className, size = "compact" }: { className?: string; size?: RingSize }) {
  const ring = RING[size];
  const inset = (ring.outer - ring.inner) / 2;
  return (
    <span
      className={cn("issm-loader-mark relative inline-block shrink-0", className)}
      style={{ width: ring.outer, height: ring.outer }}
      aria-hidden
    >
      <span
        className="issm-loader-arc absolute inset-0 box-border rounded-full"
        style={{
          borderStyle: "solid",
          borderWidth: ring.outerWidth,
          borderColor: LOADER_TRACK,
          borderTopColor: LOADER_RED,
          borderRightColor: LOADER_RED,
        }}
      />
      <span
        className="issm-loader-arc-inner absolute box-border rounded-full"
        style={{
          inset,
          borderStyle: "solid",
          borderWidth: ring.innerWidth,
          borderColor: "transparent",
          borderTopColor: LOADER_RED,
          borderLeftColor: LOADER_RED,
        }}
      />
    </span>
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
      <IssmSpinner size="compact" />
      <span>{label}</span>
    </>
  );
}

function LoaderCopy({ label, size }: { label: string; size: RingSize }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 text-center">
      <IssmSpinner size={size} />
      <p className="m-0 text-[length:var(--issm-adm-body)] font-medium leading-5 text-[var(--issm-ink)]">{label}</p>
    </div>
  );
}

/**
 * Shared ISSM loading treatment. Full-page states center in the content area
 * with no card, border, or shadow. The shell sidebar and header stay mounted.
 */
export function IssmLoader({
  variant = "inline",
  label = "Loading…",
  className,
}: {
  variant?: IssmLoaderVariant;
  label?: string;
  className?: string;
}) {
  if (variant === "button") {
    return <IssmSpinner size="compact" className={className} />;
  }

  if (variant === "inline") {
    return (
      <span
        className={cn("inline-flex items-center gap-2 text-sm text-[var(--issm-ink)]", className)}
        role="status"
        aria-live="polite"
      >
        <IssmSpinner size="compact" />
        <span>{label}</span>
      </span>
    );
  }

  const body = <LoaderCopy label={label} size="page" />;

  if (variant === "blocking") {
    return (
      <div
        className={cn("absolute inset-0 z-20 flex items-center justify-center bg-white/80 p-4", className)}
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
        "flex w-full items-center justify-center bg-transparent p-6 shadow-none",
        "min-h-[calc(100dvh-6.75rem)]",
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
