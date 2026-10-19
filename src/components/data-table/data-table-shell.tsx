"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type DataTableShellProps = {
  toolbar?: ReactNode;
  error?: ReactNode;
  empty?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
  /** When true, only the error slot is shown (never error + empty together). */
  hasError?: boolean;
  /** When true and no error, show empty instead of children. */
  isEmpty?: boolean;
};

/**
 * Thin composition wrapper for shared table UX.
 * Enforces error ≠ empty. Does not own data fetching or authorization.
 */
export function DataTableShell({
  toolbar,
  error,
  empty,
  children,
  footer,
  className,
  hasError = false,
  isEmpty = false,
}: DataTableShellProps) {
  return (
    <div className={cn("space-y-3", className)}>
      {toolbar}
      {hasError ? (
        <div data-error-state>{error}</div>
      ) : isEmpty ? (
        <div data-empty-state>{empty}</div>
      ) : (
        children
      )}
      {!hasError ? footer : null}
    </div>
  );
}
