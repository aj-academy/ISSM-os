import type { ReactNode } from "react";

/**
 * Placement-owned visual composition for all /placements routes.
 *
 * The shared College OS shell (`.issm-topbar` in globals.css) draws a bottom
 * divider under the top application bar. Placement suppresses that divider
 * without touching the shared shell or globals: this <style> tag exists only
 * while a Placement route is mounted, so Academics/Admissions are unaffected.
 */
export default function PlacementsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <style>{`.issm-topbar{border-bottom:none}`}</style>
      {children}
    </>
  );
}
