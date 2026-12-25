import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Communications workspace uses the available content width.
 * AutomationShell stays capped for the older automation screens.
 */
export function CommunicationsShell({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("w-full max-w-[96rem] space-y-4", className)}>{children}</div>;
}
