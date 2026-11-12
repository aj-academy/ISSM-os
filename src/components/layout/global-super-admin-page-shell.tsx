import type { ReactNode } from "react";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";

/**
 * Content-only Super Admin page chrome.
 * Shell is mounted once in `super-admin/layout.tsx` (Academics Admin pattern).
 * Title lives in ShellPageChrome only — no duplicated SectionHeader/description.
 * Uses issm-page-stack so Production scroll ownership stays intact.
 */
export function GlobalSuperAdminPageShell({
  title,
  children,
}: {
  /** @deprecated Session is resolved in the persistent layout. Kept for call-site compatibility. */
  session?: unknown;
  title: string;
  /** @deprecated Active nav is resolved from the URL. Kept for call-site compatibility. */
  sidebarCurrent?: string;
  /** @deprecated Redundant chrome copy removed from premium UI. Kept for call-site compatibility. */
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="issm-page-stack">
      <ShellPageChrome pageTitle={title} />
      {children}
    </div>
  );
}
