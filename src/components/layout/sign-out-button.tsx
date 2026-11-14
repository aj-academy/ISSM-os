"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { logoutAction } from "@/server/auth/actions";
import { clearPwaStateAfterSignOut } from "@/components/pwa/clear-pwa-state";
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
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function signOut() {
    startTransition(async () => {
      // Local scope only — does not revoke other devices.
      await logoutAction({ scope: "local" });
      try {
        await clearPwaStateAfterSignOut();
      } finally {
        router.replace("/login?reason=signed_out");
      }
    });
  }

  return (
    <div className={cn(compact && "issm-sidebar-icon-tip flex justify-center", className)}>
      {compact ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-11 w-11 min-h-[44px] min-w-[44px] p-0"
          aria-label="Sign out"
          title="Sign out"
          disabled={pending}
          onClick={signOut}
        >
          <LogOut className="h-4 w-4" aria-hidden />
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-[36px]"
          disabled={pending}
          onClick={signOut}
        >
          Sign out
        </Button>
      )}
      {compact ? (
        <span className="issm-nav-tip" aria-hidden>
          Sign out
        </span>
      ) : null}
    </div>
  );
}
