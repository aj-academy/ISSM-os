import * as React from "react";
import { cn } from "@/lib/utils";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      className={cn(
        "flex h-10 w-full cursor-text rounded-[10px] border border-input bg-white px-3 py-2 text-sm ring-offset-background file:cursor-pointer file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:border-[var(--issm-brand)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(239,59,44,0.09)] disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
