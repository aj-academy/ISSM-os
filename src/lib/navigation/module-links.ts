import type { NavLink } from "@/lib/navigation/types";
import { MODULE_DASHBOARD } from "@/lib/modules/paths";
import {
  PLACEMENTS_COMPANIES,
  PLACEMENTS_DASHBOARD,
  PLACEMENTS_DRIVES,
  PLACEMENTS_MY_ASSESSMENTS,
  PLACEMENTS_MY_DRIVES,
  PLACEMENTS_MY_SELECTION_STATUS,
} from "@/lib/placement/paths";

export type AdmissionsNavProfile =
  | "counsellor"
  | "manager"
  | "admin"
  | "reviewer"
  | "panel"
  | "coordinator"
  | "auditor"
  | "limited";

/**
 * Map shell role labels to a compact Admissions nav profile.
 * Server authorization remains the source of truth; this only shapes the sidebar.
 */
export function resolveAdmissionsNavProfile(roleLabel: string): AdmissionsNavProfile {
  switch (roleLabel) {
    case "Admin":
    case "Super Admin":
    case "Module Admin":
    case "Global Super Admin":
    case "Admissions Admin":
    case "Placement Head":
      return "admin";
    case "Admissions Manager":
      return "manager";
    case "Counsellor":
      return "counsellor";
    case "Application Reviewer":
      return "reviewer";
    case "Interview Panel Member":
      return "panel";
    case "Selection Coordinator":
      return "coordinator";
    case "Admissions Auditor":
      return "auditor";
    case "Marketing User":
    case "Vendor User":
      return "limited";
    default:
      return "counsellor";
  }
}

function push(
  links: NavLink[],
  link: NavLink,
  when: boolean = true,
) {
  if (when) links.push(link);
}

/**
 * Role-aware Admissions sidebar.
 * Backward compatible: getAdmissionsNavLinks(canManageTeam, canManageSetup)
 * still works; pass roleLabel (3rd arg) for counsellor/panel/admin trimming.
 */
export function getAdmissionsNavLinks(
  canManageTeam: boolean,
  canManageSetup = canManageTeam,
  roleLabel?: string,
): NavLink[] {
  const profile = roleLabel
    ? resolveAdmissionsNavProfile(roleLabel)
    : canManageTeam
      ? "admin"
      : canManageSetup
        ? "manager"
        : "counsellor";

  const isOps = profile === "admin" || profile === "manager" || profile === "counsellor";
  const isProcess =
    isOps ||
    profile === "reviewer" ||
    profile === "panel" ||
    profile === "coordinator" ||
    profile === "auditor";
  const showIntegrations = profile === "admin";
  const showAutomation = profile === "admin";
  const showReports =
    profile === "admin" ||
    profile === "manager" ||
    profile === "auditor" ||
    profile === "counsellor";
  const showTeam = canManageTeam || profile === "admin";
  const showSettings = canManageSetup || profile === "admin" || profile === "manager";
  const showAdminHub = canManageTeam || profile === "admin";
  const showLeads = isOps || profile === "limited" || profile === "auditor";
  const showMyWork = isOps;
  const showApplications = isProcess;
  const showInterviews =
    isOps || profile === "panel" || profile === "coordinator" || profile === "auditor";
  const showOffers = isOps || profile === "coordinator" || profile === "auditor";
  const showConfirmed = isOps || profile === "coordinator" || profile === "auditor";

  const links: NavLink[] = [];

  // —— Overview ——
  push(links, {
    href: MODULE_DASHBOARD.ADMISSIONS,
    label: "Dashboard",
    key: "dashboard",
    icon: "⌂",
    group: "Overview",
  });

  if (profile === "panel") {
    push(links, {
      href: "/admissions/interviews?filter=assigned",
      label: "My Assigned Interviews",
      key: "interviews",
      icon: "◉",
      group: "My Reviews",
    });
    push(links, {
      href: "/admissions/applications",
      label: "Applications",
      key: "applications",
      icon: "▦",
      group: "My Reviews",
    });
    return links;
  }

  if (profile === "reviewer") {
    push(links, {
      href: "/admissions/applications",
      label: "Applications",
      key: "applications",
      icon: "▦",
      group: "Reviews",
    });
    push(links, {
      href: "/admissions/applications?status=UNDER_REVIEW",
      label: "Under Review",
      key: "applications-review",
      icon: "▣",
      group: "Reviews",
    });
    return links;
  }

  // —— Leads ——
  push(
    links,
    {
      href: "/admissions/leads",
      label: "Lead Management",
      key: "leads",
      icon: "☎",
      group: "Leads",
    },
    showLeads,
  );
  push(
    links,
    {
      href: "/admissions/work",
      label: "My Work",
      key: "work",
      icon: "✓",
      group: "Leads",
    },
    showMyWork,
  );
  push(
    links,
    {
      href: "/admissions/work?activityType=FOLLOW_UP",
      label: "Follow-ups",
      key: "work-followups",
      icon: "↻",
      group: "Leads",
    },
    showMyWork,
  );
  push(
    links,
    {
      href: "/admissions/work?activityType=TASK",
      label: "Tasks",
      key: "work-tasks",
      icon: "☑",
      group: "Leads",
    },
    showMyWork,
  );
  push(
    links,
    {
      href: "/admissions/leads?queue=UNASSIGNED",
      label: "Unassigned",
      key: "leads-unassigned",
      icon: "⊘",
      group: "Leads",
    },
    profile === "admin" || profile === "manager",
  );
  push(
    links,
    {
      href: "/admissions/leads?queue=NEEDS_FOLLOW_UP",
      label: "Needs Follow-up",
      key: "leads-needs-followup",
      icon: "!",
      group: "Leads",
    },
    showMyWork,
  );

  // —— Applications ——
  push(
    links,
    {
      href: "/admissions/applications",
      label: "All Applications",
      key: "applications",
      icon: "▦",
      group: "Applications",
    },
    showApplications,
  );
  push(
    links,
    {
      href: "/admissions/applications?status=SUBMITTED",
      label: "Submitted",
      key: "applications-submitted",
      icon: "↘",
      group: "Applications",
    },
    showApplications && (profile === "admin" || profile === "manager" || profile === "counsellor"),
  );

  // —— Interviews ——
  push(
    links,
    {
      href: "/admissions/interviews",
      label: "Interviews",
      key: "interviews",
      icon: "◉",
      group: "Interviews",
    },
    showInterviews,
  );
  push(
    links,
    {
      href: "/admissions/interviews?filter=upcoming",
      label: "Upcoming",
      key: "interviews-upcoming",
      icon: "◷",
      group: "Interviews",
    },
    showInterviews && profile !== "auditor",
  );

  // —— Selection / Offers ——
  push(
    links,
    {
      href: "/admissions/offers",
      label: "All Offers",
      key: "offers",
      icon: "✦",
      group: "Offers",
    },
    showOffers,
  );
  push(
    links,
    {
      href: "/admissions/offers?status=DRAFT",
      label: "Draft",
      key: "offers-draft",
      icon: "✎",
      group: "Offers",
    },
    showOffers && (profile === "admin" || profile === "manager" || profile === "coordinator"),
  );
  push(
    links,
    {
      href: "/admissions/offers?status=ISSUED",
      label: "Issued",
      key: "offers-issued",
      icon: "↗",
      group: "Offers",
    },
    showOffers,
  );
  push(
    links,
    {
      href: "/admissions/offers?status=ACCEPTED",
      label: "Accepted",
      key: "offers-accepted",
      icon: "✔",
      group: "Offers",
    },
    showOffers,
  );
  push(
    links,
    {
      href: "/admissions/offers?status=DECLINED",
      label: "Declined",
      key: "offers-declined",
      icon: "✕",
      group: "Offers",
    },
    showOffers && (profile === "admin" || profile === "manager"),
  );

  // —— Confirmed ——
  push(
    links,
    {
      href: "/admissions/confirmed",
      label: "Confirmed Admissions",
      key: "confirmed",
      icon: "✔",
      group: "Admissions",
    },
    showConfirmed,
  );
  push(
    links,
    {
      href: "/admissions/confirmed?handoverStatus=PENDING",
      label: "Pending Handover",
      key: "confirmed-handover",
      icon: "⇢",
      group: "Admissions",
    },
    showConfirmed && (profile === "admin" || profile === "manager"),
  );

  // —— Integrations (admin) ——
  push(
    links,
    {
      href: "/admissions/integrations",
      label: "Integrations",
      key: "integrations",
      icon: "☍",
      group: "Integrations",
    },
    showIntegrations,
  );
  push(
    links,
    {
      href: "/admissions/imports",
      label: "Excel / CSV Import",
      key: "imports",
      icon: "⇪",
      group: "Integrations",
    },
    showIntegrations,
  );
  push(
    links,
    {
      href: "/admissions/integrations/history",
      label: "Intake Monitor",
      key: "intake-monitor",
      icon: "⌕",
      group: "Integrations",
    },
    showIntegrations,
  );

  // —— Automation (admin) ——
  push(
    links,
    {
      href: "/admissions/automation",
      label: "Automation",
      key: "automation",
      icon: "⟳",
      group: "Automation",
    },
    showAutomation,
  );
  push(
    links,
    {
      href: "/admissions/automation/rules",
      label: "Rules",
      key: "automation-rules",
      icon: "⚙",
      group: "Automation",
    },
    showAutomation,
  );
  push(
    links,
    {
      href: "/admissions/automation/templates",
      label: "Templates",
      key: "automation-templates",
      icon: "▤",
      group: "Automation",
    },
    showAutomation,
  );
  push(
    links,
    {
      href: "/admissions/automation/channels",
      label: "WhatsApp / Email",
      key: "automation-channels",
      icon: "✉",
      group: "Automation",
    },
    showAutomation,
  );
  push(
    links,
    {
      href: "/admissions/automation/operations",
      label: "Operations",
      key: "automation-operations",
      icon: "↺",
      group: "Automation",
    },
    showAutomation,
  );

  // —— Reports ——
  push(
    links,
    {
      href: "/admissions/reports",
      label: "Reports",
      key: "reports",
      icon: "▤",
      group: "Reports",
    },
    showReports,
  );

  // —— Administration ——
  push(
    links,
    {
      href: "/admissions/team",
      label: "Team",
      key: "team",
      icon: "◎",
      group: "Administration",
    },
    showTeam,
  );
  push(
    links,
    {
      href: "/admissions/settings",
      label: "Settings",
      key: "settings",
      icon: "▣",
      group: "Administration",
    },
    showSettings,
  );
  push(
    links,
    {
      href: "/admissions/admin",
      label: "Admin",
      key: "admin",
      icon: "◈",
      group: "Administration",
    },
    showAdminHub,
  );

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
];

export const placementsCoordinatorNavLinks: NavLink[] = [
  { href: PLACEMENTS_DASHBOARD, label: "Dashboard", key: "dashboard", icon: "⌂" },
  { href: PLACEMENTS_COMPANIES, label: "Companies", key: "placement-companies", icon: "▣" },
  { href: PLACEMENTS_DRIVES, label: "Drives", key: "placement-drives", icon: "▶" },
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
];
