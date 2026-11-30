"use client";

import { Loader2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

type ButtonProps = ComponentProps<typeof Button> & VariantProps<typeof buttonVariants>;

/**
 * Admissions button with loading indication.
 * Prefer this wrapper over inventing a second button system.
 */
export function AdmissionsLoadingButton({
  loading = false,
  loadingLabel = "Working…",
  children,
  disabled,
  className,
  ...props
}: ButtonProps & {
  loading?: boolean;
  loadingLabel?: string;
}) {
  return (
    <Button
      {...props}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(loading && "relative", className)}
    >
      {loading ? (
        <>
          <Loader2
            className="h-4 w-4 shrink-0 animate-spin text-[var(--issm-brand,#c93656)]"
            aria-hidden
          />
          <span>{loadingLabel}</span>
        </>
      ) : (
        children
      )}
    </Button>
  );
}
