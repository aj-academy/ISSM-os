import type { ReactNode } from "react";

/**
 * Placement route group layout.
 * Outer shell chrome (logo-only sidebar, no application top bar) is applied via
 * DashboardShell → IssmAppShell academic-admin chrome for Placement roles.
 */
export default function PlacementsLayout({ children }: { children: ReactNode }) {
  return children;
}
