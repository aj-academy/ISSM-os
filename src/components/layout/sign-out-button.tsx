import { LogOut } from "lucide-react";
import { logoutAction } from "@/server/auth/actions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function SignOutButton({
  compact = false,
  className,
}: {
  /** Icon-only control for collapsed sidebars. */
  compact?: boolean;
  className?: string;
} = {}) {
  return (
    <form
      action={logoutAction}
      className={cn(compact && "issm-sidebar-icon-tip flex justify-center", className)}
    >
      {compact ? (
        <Button
          type="submit"
          variant="outline"
          size="sm"
          className="h-11 w-11 min-h-[44px] min-w-[44px] p-0"
          aria-label="Sign out"
          title="Sign out"
        >
          <LogOut className="h-4 w-4" aria-hidden />
        </Button>
      ) : (
        <Button type="submit" variant="outline" size="sm" className="min-h-[36px]">
          Sign out
        </Button>
      )}
      {compact ? (
        <span className="issm-nav-tip" aria-hidden>
          Sign out
        </span>
      ) : null}
    </form>
  );
}
