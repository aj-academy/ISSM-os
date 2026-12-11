/**
 * Routes that already refresh campus-scoped data via `issm:campus-changed`
 * SoftDesk clients (or do not inherit sidebar campus) should skip the
 * unconditional full RSC `router.refresh()` after a successful cookie switch.
 *
 * Failures still refresh so chrome and page state reconverge.
 */
export function shouldSkipCampusRouterRefresh(pathname: string): boolean {
  const path = pathname.split("?")[0] ?? pathname;

  // GSA Users directory is institution-wide and uses its own table Campus filter.
  if (path === "/super-admin/users" || path.startsWith("/super-admin/users/")) {
    return true;
  }

  // GSA Dashboard SoftDesk refetches KPIs from JSON after the campus event.
  if (path === "/super-admin/dashboard" || path === "/super-admin") {
    return true;
  }

  // Academics SoftDesk desks (admin / coordinator / faculty) listen for campus-changed.
  if (
    path.startsWith("/academics/") ||
    path.startsWith("/coordinator/") ||
    path.startsWith("/faculty/")
  ) {
    return true;
  }

  return false;
}
