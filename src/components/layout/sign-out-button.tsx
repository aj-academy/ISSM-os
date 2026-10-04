import { LogOut } from "lucide-react";
import { logoutAction } from "@/server/auth/actions";
import { Button } from "@/components/ui/button";

export function SignOutButton({ compact = false }: { compact?: boolean }) {
  return (
    <form action={logoutAction} className={compact ? "issm-sidebar-icon-tip" : undefined}>
      <Button
        type="submit"
        variant="outline"
        size="sm"
        className={compact ? "h-9 w-9 p-0" : undefined}
        title={compact ? "Sign out" : undefined}
        aria-label="Sign out"
      >
        {compact ? <LogOut className="h-4 w-4" aria-hidden /> : "Sign out"}
      </Button>
      {compact ? (
        <span className="issm-nav-tip" aria-hidden>
          Sign out
        </span>
      ) : null}
    </form>
  );
}
