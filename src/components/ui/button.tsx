import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { IssmSpinner } from "@/components/ux/issm-loader";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-[var(--issm-radius-control)] text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:bg-[var(--issm-disabled-bg)] disabled:text-[var(--issm-disabled-fg)] disabled:opacity-100",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-[var(--issm-brand-dark)]",
        /** Soft filled alternate — preserved for existing Academics/Placements callers. */
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        /** Admissions premium secondary — navy emphasis without using the action accent. */
        navy: "bg-[var(--issm-navy)] text-white hover:bg-[color-mix(in_srgb,var(--issm-navy)_88%,black)]",
        outline:
          "border border-input bg-[var(--issm-surface)] text-[var(--issm-ink)] hover:bg-[var(--issm-surface-muted)] hover:text-[var(--issm-ink)]",
        ghost: "text-[var(--issm-ink)] hover:bg-[var(--issm-surface-muted)] hover:text-[var(--issm-ink)]",
        link: "text-primary underline-offset-4 hover:underline",
        destructive:
          "border border-[var(--issm-danger)]/35 bg-white text-[var(--issm-danger)] hover:bg-[var(--issm-danger-soft)]",
      },
      size: {
        default: "h-10 min-h-10 px-4 py-2",
        sm: "h-9 min-h-9 rounded-md px-3",
        /** Academics primary page actions (~32px). Additive — other modules keep default/sm. */
        compact: "h-8 min-h-8 rounded-[var(--issm-radius-control)] px-3 text-[13px] font-semibold",
        /** Academics row actions (~28px). */
        row: "h-7 min-h-7 rounded-md px-2 text-[12px] font-semibold",
        /** Touch-friendly icon control — always pair with an accessible name. */
        icon: "h-10 w-10 min-h-10 min-w-10 rounded-md p-0",
        lg: "h-11 min-h-11 rounded-md px-8",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  loading = false,
  loadingLabel,
  disabled,
  children,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    loading?: boolean;
    loadingLabel?: string;
  }) {
  const Comp = asChild ? Slot : "button";
  const showLoading = Boolean(loading) && !asChild;
  return (
    <Comp
      {...props}
      className={cn(buttonVariants({ variant, size, className }))}
      disabled={asChild ? disabled : disabled || showLoading}
      aria-busy={showLoading || undefined}
      data-loading={showLoading ? "true" : undefined}
    >
      {showLoading ? (
        <>
          <IssmSpinner className="text-current" />
          <span>{loadingLabel ?? children}</span>
        </>
      ) : (
        children
      )}
    </Comp>
  );
}

export { Button, buttonVariants };
