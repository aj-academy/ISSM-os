import type { NavLink } from "@/lib/navigation/types";
import { MODULE_DASHBOARD } from "@/lib/modules/paths";
import {
  PLACEMENTS_COMPANIES,
  PLACEMENTS_DASHBOARD,
  PLACEMENTS_DRIVES,
  PLACEMENTS_MY_ASSESSMENTS,
  PLACEMENTS_MY_DRIVES,
  PLACEMENTS_MY_OFFERS,
  PLACEMENTS_MY_SELECTION_STATUS,
  PLACEMENTS_REPORTS,
} from "@/lib/placement/paths";

export function getAdmissionsNavLinks(canManageTeam: boolean, canManageSetup = canManageTeam): NavLink[] {
  const links: NavLink[] = [
    { href: MODULE_DASHBOARD.ADMISSIONS, label: "Dashboard", key: "dashboard", icon: "⌂" },
    { href: "/admissions/leads", label: "Leads", key: "leads", icon: "☎" },
    { href: "/admissions/applications", label: "Applications", key: "applications", icon: "▦" },
    { href: "/admissions/interviews", label: "Interviews", key: "interviews", icon: "◉" },
    { href: "/admissions/offers", label: "Offers", key: "offers", icon: "✦" },
    { href: "/admissions/confirmed", label: "Confirmed", key: "confirmed", icon: "✔" },
  ];
  if (canManageTeam) {
    links.unshift({ href: "/admissions/admin", label: "Admin", key: "admin", icon: "◈" });
    links.push({ href: "/admissions/team", label: "Team Access", key: "team", icon: "◎" });
  }
  if (canManageSetup) {
    links.push({ href: "/admissions/settings", label: "Admissions Setup", key: "settings", icon: "▣" });
  }
  return links;
}

export const admissionsNavLinks = getAdmissionsNavLinks(false);

export const placementsNavLinks: NavLink[] = [
  { href: PLACEMENTS_DASHBOARD, label: "Dashboard", key: "dashboard", icon: "⌂" },
];

export const placementsAdminNavLinks: NavLink[] = [
  { href: PLACEMENTS_DASHBOARD, label: "Dashboard", key: "dashboard", icon: "⌂" },
  { href: PLACEMENTS_COMPANIES, label: "Companies", key: "placement-companies", icon: "▣" },
  { href: PLACEMENTS_DRIVES, label: "Drives", key: "placement-drives", icon: "▶" },
  { href: PLACEMENTS_REPORTS, label: "Reports", key: "placement-reports", icon: "▦" },
];

export const placementsCoordinatorNavLinks: NavLink[] = [
  { href: PLACEMENTS_DASHBOARD, label: "Dashboard", key: "dashboard", icon: "⌂" },
  { href: PLACEMENTS_COMPANIES, label: "Companies", key: "placement-companies", icon: "▣" },
  { href: PLACEMENTS_DRIVES, label: "Drives", key: "placement-drives", icon: "▶" },
  { href: PLACEMENTS_REPORTS, label: "Reports", key: "placement-reports", icon: "▦" },
];

export const placementsStudentNavLinks: NavLink[] = [
  { href: PLACEMENTS_DASHBOARD, label: "Dashboard", key: "dashboard", icon: "⌂" },
  { href: PLACEMENTS_MY_DRIVES, label: "My drives", key: "my-drives", icon: "◎" },
  { href: PLACEMENTS_MY_ASSESSMENTS, label: "My assessments", key: "my-assessments", icon: "▣" },
  {
    href: PLACEMENTS_MY_SELECTION_STATUS,
    label: "My selection status",
    key: "my-selection-status",
    icon: "▶",
  },
  { href: PLACEMENTS_MY_OFFERS, label: "My offers", key: "my-offers", icon: "✦" },
];
