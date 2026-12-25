import type { NavLink } from "@/lib/navigation/types";
import { getAdmissionsNavLinks } from "@/lib/navigation/module-links";
import { resolveSidebarLinks } from "@/lib/navigation/resolve-sidebar-links";

/**
 * Authoritative Admissions navigation model (Prompt 03).
 * Derives exclusively from `getAdmissionsNavLinks` / `resolveSidebarLinks` —
 * never invents routes or permissions.
 */

export const ADMISSIONS_NAV_GROUP_ORDER = [
  "Overview",
  "Notifications",
  "CRM",
  "Admissions Process",
  "Communications",
  "Operations",
  "Management",
  "My Reviews",
  "Reviews",
  "Menu",
] as const;

export type AdmissionsNavGroupLabel = (typeof ADMISSIONS_NAV_GROUP_ORDER)[number] | string;

export type AdmissionsNavGroup = {
  label: string;
  items: NavLink[];
};

/** Preferred mobile bottom destinations, in display order. */
export const ADMISSIONS_BOTTOM_NAV_PREFERRED_KEYS = [
  "dashboard",
  "leads",
  "work",
  "applications",
] as const;

export type AdmissionsBottomNavItem =
  | { kind: "link"; link: NavLink }
  | { kind: "more"; label: "More"; key: "more" };

export function buildAdmissionsNavLinksForRole(roleLabel: string): NavLink[] {
  return resolveSidebarLinks(roleLabel, "ADMISSIONS");
}

/** Direct builder when team/setup flags are already known (tests / server layout). */
export function buildAdmissionsNavLinksFromFlags(
  canManageTeam: boolean,
  canManageSetup: boolean,
  roleLabel?: string,
): NavLink[] {
  return getAdmissionsNavLinks(canManageTeam, canManageSetup, roleLabel);
}

export function groupAdmissionsNavLinks(links: NavLink[]): AdmissionsNavGroup[] {
  const buckets = new Map<string, NavLink[]>();
  for (const link of links) {
    const label = link.group ?? "Menu";
    const list = buckets.get(label) ?? [];
    list.push(link);
    buckets.set(label, list);
  }

  const ordered: AdmissionsNavGroup[] = [];
  const seen = new Set<string>();
  for (const label of ADMISSIONS_NAV_GROUP_ORDER) {
    const items = buckets.get(label);
    if (!items?.length) continue;
    ordered.push({ label, items });
    seen.add(label);
  }
  for (const [label, items] of buckets) {
    if (seen.has(label)) continue;
    ordered.push({ label, items });
  }
  return ordered;
}

/**
 * Role-aware bottom destinations: only authorized, non-disabled links.
 * Always appends a synthetic "More" entry for the full drawer menu.
 */
export function selectAdmissionsBottomNavItems(links: NavLink[]): AdmissionsBottomNavItem[] {
  const byKey = new Map(links.filter((l) => !l.disabled).map((l) => [l.key, l]));
  const items: AdmissionsBottomNavItem[] = [];
  for (const key of ADMISSIONS_BOTTOM_NAV_PREFERRED_KEYS) {
    const link = byKey.get(key);
    if (link) items.push({ kind: "link", link });
  }
  // Ensure at least one real destination when preferred keys are unavailable (e.g. panel).
  if (items.length === 0) {
    const first = links.find((l) => !l.disabled);
    if (first) items.push({ kind: "link", link: first });
  }
  items.push({ kind: "more", label: "More", key: "more" });
  return items.slice(0, 5);
}

export function findAdmissionsNavLink(links: NavLink[], key: string): NavLink | undefined {
  return links.find((link) => link.key === key);
}

/** Compact label for dense chrome (bottom nav / collapsed rail). */
export function compactAdmissionsNavLabel(link: NavLink): string {
  switch (link.key) {
    case "dashboard":
      return "Home";
    case "work":
      return "My Work";
    case "calls":
      return "Calls";
    case "documents-queue":
      return "Docs";
    case "eligibility-queue":
      return "Eligibility";
    case "assessment-queue":
      return "Assess";
    case "assessment-center":
      return "Assessments";
    case "deletion-requests":
      return "Deletions";
    case "duplicates":
      return "Duplicates";
    case "email-campaigns":
      return "Email";
    case "email-automation":
      return "Email Auto";
    case "whatsapp-campaigns":
      return "WhatsApp";
    case "whatsapp-automation":
      return "WA Auto";
    default:
      return link.label.length > 12 ? link.label.split(" / ")[0] ?? link.label : link.label;
  }
}
