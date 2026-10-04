import type { NavLink } from "@/lib/navigation/types";
import { MODULE_DASHBOARD } from "@/lib/modules/paths";
import {
  PLACEMENTS_COMPANIES,
  PLACEMENTS_DASHBOARD,
  PLACEMENTS_DRIVES,
  PLACEMENTS_HIRING_JOURNEY,
  PLACEMENTS_MY_DRIVES,
  PLACEMENTS_MY_OFFERS,
  PLACEMENTS_MY_SELECTION_STATUS,
  PLACEMENTS_OFFERS,
  PLACEMENTS_REPORTS,
  PLACEMENTS_STUDENT_DATA,
  PLACEMENTS_STUDENTS,
} from "@/lib/placement/paths";

/** Operational queue routes (manager/admin process work). */
export const DOCUMENT_QUEUE_HREF = "/admissions/queues/documents";
export const ELIGIBILITY_QUEUE_HREF = "/admissions/queues/eligibility";
export const ASSESSMENT_QUEUE_HREF = "/admissions/queues/assessments";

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

function push(links: NavLink[], link: NavLink, when: boolean = true) {
  if (when) links.push(link);
}

/**
 * Compact primary Admissions sidebar.
 * Secondary workflows live in page tabs/filters (Lead Management, My Work, queues).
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
  const showQueues =
    profile === "admin" ||
    profile === "manager" ||
    profile === "coordinator" ||
    profile === "reviewer";
  const showAssessmentQueue =
    profile === "admin" || profile === "manager" || profile === "coordinator";
  // Integrations / Automation pages serve lead-ops managers (Admin + Manager).
  const showIntegrations = profile === "admin" || profile === "manager";
  const showAutomation = profile === "admin" || profile === "manager";
  const showReports =
    profile === "admin" ||
    profile === "manager" ||
    profile === "auditor" ||
    profile === "counsellor";
  // Team / Admin hub pages are guarded for module / global admins only.
  const showTeam = canManageTeam;
  const showSettings = canManageSetup || profile === "admin" || profile === "manager";
  const showAdminHub = canManageTeam;
  const showLeads = isOps || profile === "limited" || profile === "auditor";
  const showMyWork = isOps;
  const showApplications = isProcess;
  const showInterviews =
    isOps || profile === "panel" || profile === "coordinator" || profile === "auditor";
  const showOffers = isOps || profile === "coordinator" || profile === "auditor";
  const showConfirmed = isOps || profile === "coordinator" || profile === "auditor";

  const links: NavLink[] = [];

  push(links, {
    href: MODULE_DASHBOARD.ADMISSIONS,
    label: "Dashboard",
    key: "dashboard",
    icon: "LayoutDashboard",
    group: "Overview",
  });

  if (profile === "panel") {
    push(links, {
      href: "/admissions/interviews?filter=assigned",
      label: "My Assigned Interviews",
      key: "interviews",
      icon: "CalendarCheck",
      group: "My Reviews",
    });
    push(links, {
      href: "/admissions/applications",
      label: "Applications",
      key: "applications",
      icon: "FileStack",
      group: "My Reviews",
    });
    return links;
  }

  if (profile === "reviewer") {
    push(links, {
      href: "/admissions/applications",
      label: "Applications",
      key: "applications",
      icon: "FileStack",
      group: "Reviews",
    });
    push(links, {
      href: DOCUMENT_QUEUE_HREF,
      label: "Documents Queue",
      key: "documents-queue",
      icon: "FolderOpen",
      group: "Reviews",
    });
    push(links, {
      href: ELIGIBILITY_QUEUE_HREF,
      label: "Eligibility Queue",
      key: "eligibility-queue",
      icon: "ShieldCheck",
      group: "Reviews",
    });
    return links;
  }

  // —— Leads (primary only; queues are in-page) ——
  push(
    links,
    {
      href: "/admissions/leads",
      label: "Lead Management",
      key: "leads",
      icon: "Users",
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
      icon: "ClipboardList",
      group: "Leads",
    },
    showMyWork,
  );

  // —— Applications ——
  push(
    links,
    {
      href: "/admissions/applications",
      label: "Applications",
      key: "applications",
      icon: "FileStack",
      group: "Applications",
    },
    showApplications,
  );
  push(
    links,
    {
      href: DOCUMENT_QUEUE_HREF,
      label: "Documents Queue",
      key: "documents-queue",
      icon: "FolderOpen",
      group: "Applications",
    },
    showQueues,
  );
  push(
    links,
    {
      href: ELIGIBILITY_QUEUE_HREF,
      label: "Eligibility Queue",
      key: "eligibility-queue",
      icon: "ShieldCheck",
      group: "Applications",
    },
    showQueues,
  );
  push(
    links,
    {
      href: ASSESSMENT_QUEUE_HREF,
      label: "Assessment Queue",
      key: "assessment-queue",
      icon: "GraduationCap",
      group: "Applications",
    },
    showAssessmentQueue,
  );
  push(
    links,
    {
      href: "/admissions/interviews",
      label: "Interviews",
      key: "interviews",
      icon: "CalendarCheck",
      group: "Applications",
    },
    showInterviews,
  );
  push(
    links,
    {
      href: "/admissions/offers",
      label: "Offers",
      key: "offers",
      icon: "BadgeCheck",
      group: "Applications",
    },
    showOffers,
  );
  push(
    links,
    {
      href: "/admissions/confirmed",
      label: "Confirmed Admissions",
      key: "confirmed",
      icon: "UserCheck",
      group: "Applications",
    },
    showConfirmed,
  );

  // —— Operations ——
  push(
    links,
    {
      href: "/admissions/integrations",
      label: "Integrations",
      key: "integrations",
      icon: "Plug",
      group: "Operations",
    },
    showIntegrations,
  );
  push(
    links,
    {
      href: "/admissions/imports",
      label: "Excel / CSV Import",
      key: "imports",
      icon: "Upload",
      group: "Operations",
    },
    showIntegrations,
  );
  push(
    links,
    {
      href: "/admissions/automation",
      label: "Automation",
      key: "automation",
      icon: "Workflow",
      group: "Operations",
    },
    showAutomation,
  );
  push(
    links,
    {
      href: "/admissions/reports",
      label: "Reports",
      key: "reports",
      icon: "BarChart3",
      group: "Operations",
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
      icon: "UsersRound",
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
      icon: "Settings",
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
      icon: "Shield",
      group: "Administration",
    },
    showAdminHub,
  );

  return links;
}

export const admissionsNavLinks = getAdmissionsNavLinks(false);

export const placementsNavLinks: NavLink[] = [
  { href: PLACEMENTS_DASHBOARD, label: "Dashboard", key: "dashboard", icon: "LayoutDashboard" },
];

export const placementsAdminNavLinks: NavLink[] = [
  { href: PLACEMENTS_DASHBOARD, label: "Dashboard", key: "dashboard", icon: "LayoutDashboard" },
  { href: PLACEMENTS_COMPANIES, label: "Companies", key: "placement-companies", icon: "Building2" },
  { href: PLACEMENTS_DRIVES, label: "Drives", key: "placement-drives", icon: "BriefcaseBusiness" },
  { href: PLACEMENTS_STUDENT_DATA, label: "Student Data", key: "placement-student-data", icon: "BookUser" },
  { href: PLACEMENTS_STUDENTS, label: "Students", key: "placement-students", icon: "Users" },
  { href: PLACEMENTS_HIRING_JOURNEY, label: "Hiring Journey", key: "placement-hiring", icon: "Workflow" },
  { href: PLACEMENTS_OFFERS, label: "Offers & Joining", key: "placement-offers", icon: "BadgeCheck" },
  { href: PLACEMENTS_REPORTS, label: "Reports", key: "placement-reports", icon: "ChartNoAxesCombined" },
];

export const placementsCoordinatorNavLinks: NavLink[] = [
  { href: PLACEMENTS_DASHBOARD, label: "Dashboard", key: "dashboard", icon: "LayoutDashboard" },
  { href: PLACEMENTS_COMPANIES, label: "Companies", key: "placement-companies", icon: "Building2" },
  { href: PLACEMENTS_DRIVES, label: "Drives", key: "placement-drives", icon: "BriefcaseBusiness" },
  { href: PLACEMENTS_STUDENT_DATA, label: "Student Data", key: "placement-student-data", icon: "BookUser" },
  { href: PLACEMENTS_STUDENTS, label: "Students", key: "placement-students", icon: "Users" },
  { href: PLACEMENTS_HIRING_JOURNEY, label: "Hiring Journey", key: "placement-hiring", icon: "Workflow" },
  { href: PLACEMENTS_OFFERS, label: "Offers & Joining", key: "placement-offers", icon: "BadgeCheck" },
  { href: PLACEMENTS_REPORTS, label: "Reports", key: "placement-reports", icon: "ChartNoAxesCombined" },
];

export const placementsStudentNavLinks: NavLink[] = [
  { href: PLACEMENTS_DASHBOARD, label: "Dashboard", key: "dashboard", icon: "LayoutDashboard" },
  { href: PLACEMENTS_MY_DRIVES, label: "Opportunities", key: "my-drives", icon: "BriefcaseBusiness" },
  {
    href: PLACEMENTS_MY_SELECTION_STATUS,
    label: "My Placement Journey",
    key: "my-selection-status",
    icon: "Workflow",
  },
  { href: PLACEMENTS_MY_OFFERS, label: "Offers", key: "my-offers", icon: "BadgeCheck" },
];
