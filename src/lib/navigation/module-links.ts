import type { NavLink } from "@/lib/navigation/types";
import { MODULE_DASHBOARD } from "@/lib/modules/paths";

export const admissionsNavLinks: NavLink[] = [
  { href: MODULE_DASHBOARD.ADMISSIONS, label: "Dashboard", key: "dashboard", icon: "⌂" },
];

export const placementsNavLinks: NavLink[] = [
  { href: MODULE_DASHBOARD.PLACEMENTS, label: "Dashboard", key: "dashboard", icon: "⌂" },
];
