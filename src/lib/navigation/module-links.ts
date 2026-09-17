import type { NavLink } from "@/lib/navigation/types";
import { MODULE_DASHBOARD } from "@/lib/modules/paths";
import {
  PLACEMENTS_COMPANIES,
  PLACEMENTS_DASHBOARD,
  PLACEMENTS_DRIVES,
  PLACEMENTS_MY_DRIVES,
} from "@/lib/placement/paths";

export const admissionsNavLinks: NavLink[] = [
  { href: MODULE_DASHBOARD.ADMISSIONS, label: "Dashboard", key: "dashboard", icon: "⌂" },
];

export const placementsNavLinks: NavLink[] = [
  { href: PLACEMENTS_DASHBOARD, label: "Dashboard", key: "dashboard", icon: "⌂" },
];

export const placementsAdminNavLinks: NavLink[] = [
  { href: PLACEMENTS_DASHBOARD, label: "Dashboard", key: "dashboard", icon: "⌂" },
  { href: PLACEMENTS_COMPANIES, label: "Companies", key: "placement-companies", icon: "▣" },
  { href: PLACEMENTS_DRIVES, label: "Drives", key: "placement-drives", icon: "▶" },
];

export const placementsStudentNavLinks: NavLink[] = [
  { href: PLACEMENTS_DASHBOARD, label: "Dashboard", key: "dashboard", icon: "⌂" },
  { href: PLACEMENTS_MY_DRIVES, label: "My drives", key: "my-drives", icon: "◎" },
];
