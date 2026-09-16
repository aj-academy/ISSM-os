import type { NavLink } from "@/lib/navigation/types";
import { MODULE_DASHBOARD } from "@/lib/modules/paths";

export function getAdmissionsNavLinks(canManageTeam: boolean): NavLink[] {
  const links: NavLink[] = [
    { href: MODULE_DASHBOARD.ADMISSIONS, label: "Dashboard", key: "dashboard", icon: "⌂" },
  ];
  if (canManageTeam) {
    links.push({ href: "/admissions/team", label: "Team Access", key: "team", icon: "◎" });
  }
  return links;
}

export const admissionsNavLinks = getAdmissionsNavLinks(false);

export const placementsNavLinks: NavLink[] = [
  { href: MODULE_DASHBOARD.PLACEMENTS, label: "Dashboard", key: "dashboard", icon: "⌂" },
];
