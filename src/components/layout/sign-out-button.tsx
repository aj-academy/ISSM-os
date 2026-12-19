"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import { logoutAction, signOutAllDevicesAction } from "@/server/auth/actions";
import { revokeDevicePushBeforeSignOut } from "@/lib/notifications/client-device";
import { clearPwaStateAfterSignOut } from "@/components/pwa/clear-pwa-state";
import {
  broadcastActiveAuthUser,
  markLocalSignOutInProgress,
} from "@/lib/auth/active-identity-sync";
import { clearAllSoftDeskCaches } from "@/lib/academics/soft-desk-page-cache";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const UNIFIED_SIGNED_OUT_HREF = "/login?reason=signed_out";

export function SignOutButton({
  compact = false,
  className,
}: {
  /** Icon-only control for collapsed sidebars. */
  compact?: boolean;
  className?: string;
} = {}) {
  const router = useRouter();
  const { confirm } = useIssmConfirm();
  const [pending, startTransition] = useTransition();

  function signOut() {
    if (pending) return;
    startTransition(async () => {
      markLocalSignOutInProgress(true);
      await revokeDevicePushBeforeSignOut();
      // Local scope only — does not revoke other devices.
      await logoutAction({ scope: "local" });
      broadcastActiveAuthUser(null);
      clearAllSoftDeskCaches();
      try {
        await clearPwaStateAfterSignOut();
      } finally {
        if (typeof window !== "undefined") {
          window.location.replace(UNIFIED_SIGNED_OUT_HREF);
        } else {
          router.replace("/login?reason=signed_out");
        }
      }
    });
  }

  async function signOutAllDevices() {
    if (pending) return;
    const ok = await confirm({
      action: "CUSTOM",
      title: "Sign out all devices?",
      message:
        "Sign out of every device using this account? This device and the others will need to sign in again.",
      confirmLabel: "Sign out everywhere",
      destructive: true,
    });
    if (!ok) return;
    startTransition(async () => {
      markLocalSignOutInProgress(true);
      await revokeDevicePushBeforeSignOut();
      await signOutAllDevicesAction();
      broadcastActiveAuthUser(null);
      clearAllSoftDeskCaches();
      try {
        await clearPwaStateAfterSignOut();
      } finally {
        if (typeof window !== "undefined") {
          window.location.replace(UNIFIED_SIGNED_OUT_HREF);
        } else {
          router.replace("/login?reason=signed_out");
        }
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
      {compact ? null : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-1 min-h-[36px] px-2 text-xs"
          disabled={pending}
          onClick={() => {
            void signOutAllDevices();
          }}
        >
          Sign out all devices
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
