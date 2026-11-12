"use client";

import { Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function AdmissionsFilterTrigger({
  count = 0,
  open = false,
  onClick,
  label = "Filters",
  className,
}: {
  count?: number;
  open?: boolean;
  onClick: () => void;
  label?: string;
  className?: string;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant={open || count > 0 ? "default" : "outline"}
      onClick={onClick}
      className={cn("min-h-9", className)}
      aria-expanded={open}
      aria-haspopup="dialog"
    >
      <Filter className="mr-1.5 h-3.5 w-3.5" aria-hidden />
      {label}
      {count > 0 ? ` (${count})` : ""}
    </Button>
  );
}
