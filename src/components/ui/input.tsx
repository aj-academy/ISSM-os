import * as React from "react";
import { cn } from "@/lib/utils";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      className={cn(
        "flex h-[var(--issm-adm-control-h)] w-full cursor-text rounded-[var(--issm-radius-control)] border border-input bg-white px-3 py-2 text-[length:var(--issm-adm-body)] ring-offset-background file:cursor-pointer file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:border-[var(--issm-brand)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--issm-focus-ring)] disabled:cursor-not-allowed disabled:bg-[var(--issm-disabled-bg)] disabled:text-[var(--issm-disabled-fg)] disabled:opacity-100",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
