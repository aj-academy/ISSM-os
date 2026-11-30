"use client";

import { Button, buttonVariants } from "@/components/ui/button";
import type { VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

type ButtonProps = ComponentProps<typeof Button> & VariantProps<typeof buttonVariants>;

/**
 * Admissions button with the shared ISSM loading indicator.
 * Prefer this wrapper over inventing a second button system.
 */
export function AdmissionsLoadingButton({
  loading = false,
  loadingLabel = "Working…",
  children,
  disabled,
  ...props
}: ButtonProps & {
  loading?: boolean;
  loadingLabel?: string;
}) {
  return (
    <Button {...props} loading={loading} loadingLabel={loadingLabel} disabled={disabled}>
      {children}
    </Button>
  );
}
