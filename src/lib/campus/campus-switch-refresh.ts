const SOFT_DESK_CAMPUS_EXACT_ROUTES = new Set([
  "/super-admin",
  "/super-admin/dashboard",
  "/academics/admin",
  "/academics/admin/students",
  "/academics/admin/faculty",
  "/academics/admin/academic",
  "/academics/admin/timetable",
  "/academics/admin/scheduling",
  "/academics/coordinator/timetable",
  "/academics/coordinator/scheduling",
  "/coordinator/timetable",
  "/coordinator/scheduling",
]);

/**
 * Routes that already refresh campus-scoped data via `issm:campus-changed`
 * SoftDesk clients (or do not inherit sidebar campus) skip the unconditional
 * full RSC `router.refresh()` after a successful cookie switch.
 *
 * Server-rendered Academics Admin, Coordinator, and Faculty routes (such as
 * Attendance, Assessments, Marks, Enrolments, Teaching Materials, and Faculty
 * Dashboard) MUST refresh on campus switch so ALU/MUST data never stays stale.
 */
export function shouldSkipCampusRouterRefresh(pathname: string): boolean {
  const path = (pathname.split("?")[0] ?? pathname).replace(/\/+$/, "") || "/";

  // GSA Users directory is institution-wide and uses its own table Campus filter.
  if (path === "/super-admin/users" || path.startsWith("/super-admin/users/")) {
    return true;
  }

  return SOFT_DESK_CAMPUS_EXACT_ROUTES.has(path);
}
