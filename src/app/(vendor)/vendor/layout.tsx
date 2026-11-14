import type { ReactNode } from "react";
import { SessionInactivityGuard } from "@/components/auth/session-inactivity-guard";
import { VendorShell } from "@/components/vendor-portal/vendor-shell";
import { guardVendorPortalRoute } from "@/server/authz/vendor-portal";

export const dynamic = "force-dynamic";

export default async function VendorPortalLayout({ children }: { children: ReactNode }) {
  const ctx = await guardVendorPortalRoute();
  return (
    <SessionInactivityGuard>
      <VendorShell
        vendorName={ctx.vendor.name}
        userName={ctx.session.user.full_name}
      >
        {children}
      </VendorShell>
    </SessionInactivityGuard>
  );
}
