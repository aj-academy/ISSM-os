import type { ReactNode } from "react";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { SectionHeader } from "@/components/dashboard/section-header";

/**
 * Content-only Super Admin page chrome.
 * Shell is mounted once in `super-admin/layout.tsx` (Academics Admin pattern).
 */
export function GlobalSuperAdminPageShell({
  title,
  description,
  children,
}: {
  /** @deprecated Session is resolved in the persistent layout. Kept for call-site compatibility. */
  session?: unknown;
  title: string;
  /** @deprecated Active nav is resolved from the URL. Kept for call-site compatibility. */
  sidebarCurrent?: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="issm-page-stack">
      <ShellPageChrome pageTitle={title} pageSubtitle={description} />
      <SectionHeader title={title} description={description} />
      {children}
    </div>
  );
}
