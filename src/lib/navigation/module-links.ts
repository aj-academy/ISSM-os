import type { NavLink } from "@/lib/navigation/types";
import { MODULE_DASHBOARD } from "@/lib/modules/paths";
import {
  PLACEMENTS_COMPANIES,
  PLACEMENTS_DASHBOARD,
  PLACEMENTS_DRIVES,
  PLACEMENTS_MY_DRIVES,
  PLACEMENTS_MY_OFFERS,
  PLACEMENTS_MY_SELECTION_STATUS,
  PLACEMENTS_OFFERS,
  PLACEMENTS_REPORTS,
  PLACEMENTS_TEAM,
  PLACEMENTS_STUDENT_DATA,
} from "@/lib/placement/paths";

/** Operational queue routes (manager/admin process work). */
export const DOCUMENT_QUEUE_HREF = "/admissions/queues/documents";
export const ELIGIBILITY_QUEUE_HREF = "/admissions/queues/eligibility";
export const ASSESSMENT_QUEUE_HREF = "/admissions/queues/assessments";
export const ASSESSMENTS_HREF = "/admissions/assessments";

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
 * Admissions sidebar grouped by operator mental model (HTML Command Center aligned).
 * Secondary workflows stay in page tabs/filters. Routes remain stable.
 */
export function getAdmissionsNavLinks(
  canManageTeam: boolean,
  canManageSetup = canManageTeam,
  roleLabel?: string,
  options?: { canBulkImportLeads?: boolean },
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
  // Scoped counsellor bulk-import grant: Imports nav only (no Automation/Vendors).
  const showImports = showIntegrations || Boolean(options?.canBulkImportLeads);
  // Vendor master + portal login: Admissions Head / Admin only (not Manager).
  const showVendorsAdmin = profile === "admin" || canManageTeam;
  const showAutomation = profile === "admin" || profile === "manager";
  // Counsellors do not use Operations. Reports is the only remaining item in
  // that group for them, so omitting it hides the section entirely.
  const showReports =
    profile === "admin" || profile === "manager" || profile === "auditor";
  // Team / Admin hub pages are guarded for module / global admins only.
  const showTeam = canManageTeam;
  const showSettings = canManageSetup || profile === "admin" || profile === "manager";
  const showAdminHub = canManageTeam;
  // Vendor User must not browse Lead CRM (privacy). Marketing User keeps limited Leads access.
  const showLeads =
    isOps ||
    profile === "auditor" ||
    (profile === "limited" && roleLabel !== "Vendor User");
  // Admin / Manager / Counsellor — list is scoped server-side (admin=all, others=own).
  const showDuplicateInbox = isOps;
  const showMyWork = isOps;
  const showApplications = isProcess;
  const showInterviews =
    isOps || profile === "panel" || profile === "coordinator" || profile === "auditor";
  const showOffers = isOps || profile === "coordinator" || profile === "auditor";
  const showConfirmed = isOps || profile === "coordinator" || profile === "auditor";
  // Deletion Requests functionality is restricted exclusively to Super Admin.
  const showDeletionRequests = Boolean(
    roleLabel && (roleLabel === "Super Admin" || roleLabel === "Global Super Admin"),
  );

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
      href: "/admissions/applications/forms",
      label: "Application Forms",
      key: "application-forms",
      icon: "ClipboardList",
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

  // —— CRM ——
  push(
    links,
    {
      href: "/admissions/leads",
      label: "Leads",
      key: "leads",
      icon: "Users",
      group: "CRM",
    },
    showLeads,
  );
  push(
    links,
    {
      href: "/admissions/deletion-requests",
      label: "Deletion Requests",
      key: "deletion-requests",
      icon: "FileWarning",
      group: "CRM",
    },
    showDeletionRequests,
  );
  push(
    links,
    {
      href: "/admissions/duplicates",
      label: "Duplicate Leads",
      key: "duplicates",
      icon: "Copy",
      group: "CRM",
    },
    showDuplicateInbox,
  );
  push(
    links,
    {
      href: "/admissions/work",
      label: "Follow-ups / My Work",
      key: "work",
      icon: "ClipboardList",
      group: "CRM",
    },
    showMyWork,
  );
  push(
    links,
    {
      href: "/admissions/calls",
      label: "Calls / Activities",
      key: "calls",
      icon: "Phone",
      group: "CRM",
    },
    showMyWork,
  );
  // Native Cloud API inbox is Lead Ops optional tooling — not counsellor sales CRM.
  // Counsellors use external wa.me from Lead Desk / Lead Profile instead.

  // —— Admissions Process ——
  push(
    links,
    {
      href: "/admissions/applications",
      label: "Applications",
      key: "applications",
      icon: "FileStack",
      group: "Admissions Process",
    },
    showApplications,
  );
  push(
    links,
    {
      href: "/admissions/applications/forms",
      label: "Application Forms",
      key: "application-forms",
      icon: "ClipboardList",
      group: "Admissions Process",
    },
    profile === "admin" || profile === "manager" || profile === "counsellor",
  );
  push(
    links,
    {
      href: DOCUMENT_QUEUE_HREF,
      label: "Documents",
      key: "documents-queue",
      icon: "FolderOpen",
      group: "Admissions Process",
    },
    showQueues,
  );
  push(
    links,
    {
      href: ELIGIBILITY_QUEUE_HREF,
      label: "Eligibility",
      key: "eligibility-queue",
      icon: "ShieldCheck",
      group: "Admissions Process",
    },
    showQueues,
  );
  push(
    links,
    {
      href: ASSESSMENT_QUEUE_HREF,
      label: "Assessments",
      key: "assessment-queue",
      icon: "GraduationCap",
      group: "Admissions Process",
    },
    showAssessmentQueue,
  );
  push(
    links,
    {
      href: ASSESSMENTS_HREF,
      label: "Assessment Center",
      key: "assessment-center",
      icon: "ClipboardList",
      group: "Admissions Process",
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
      group: "Admissions Process",
    },
    showInterviews,
  );
  push(
    links,
    {
      href: "/admissions/calendar",
      label: "Shared Calendar",
      key: "calendar",
      icon: "CalendarDays",
      group: "Admissions Process",
    },
    showApplications,
  );
  push(
    links,
    {
      href: "/admissions/counselling",
      label: "Counselling",
      key: "counselling",
      icon: "MessagesSquare",
      group: "Admissions Process",
    },
    showApplications,
  );
  push(
    links,
    {
      href: "/admissions/fees",
      label: "Fee Discussion",
      key: "fees",
      icon: "ClipboardCheck",
      group: "Admissions Process",
    },
    showApplications,
  );
  push(
    links,
    {
      href: "/admissions/selected",
      label: "Selected Students",
      key: "selected",
      icon: "FileCheck2",
      group: "Admissions Process",
    },
    showApplications,
  );
  push(
    links,
    {
      href: "/admissions/offers",
      label: "Offers",
      key: "offers",
      icon: "BadgeCheck",
      group: "Admissions Process",
    },
    showOffers,
  );
  push(
    links,
    {
      href: "/admissions/confirmed",
      label: "Confirmed / Handover",
      key: "confirmed",
      icon: "UserCheck",
      group: "Admissions Process",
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
      href: "/admissions/integrations/vendors",
      label: "Vendors",
      key: "vendors",
      icon: "Building2",
      group: "Operations",
    },
    showVendorsAdmin,
  );
  push(
    links,
    {
      href: "/admissions/imports",
      label: "Imports",
      key: "imports",
      icon: "Upload",
      // Capability-only counsellors keep Imports under CRM (Operations stays empty for them).
      group: showIntegrations ? "Operations" : "CRM",
    },
    showImports,
  );
  push(
    links,
    {
      href: "/admissions/communications/email-campaigns",
      label: "Email Campaigns",
      key: "email-campaigns",
      icon: "Mail",
      group: "Communications",
    },
    showAutomation,
  );
  push(
    links,
    {
      href: "/admissions/communications/email-automation",
      label: "Email Automation",
      key: "email-automation",
      icon: "Workflow",
      group: "Communications",
    },
    showAutomation,
  );
  push(
    links,
    {
      href: "/admissions/communications/whatsapp-campaigns",
      label: "WhatsApp Campaigns",
      key: "whatsapp-campaigns",
      icon: "MessagesSquare",
      group: "Communications",
    },
    showAutomation,
  );
  push(
    links,
    {
      href: "/admissions/communications/whatsapp-automation",
      label: "WhatsApp Automation",
      key: "whatsapp-automation",
      icon: "Megaphone",
      group: "Communications",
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

  // —— Notifications ——
  push(
    links,
    {
      href: "/admissions/notifications",
      label: "Notifications",
      key: "notifications",
      icon: "Bell",
      group: "Notifications",
    },
    true,
  );

  // —— Management ——
  push(
    links,
    {
      href: "/admissions/team",
      label: "Team",
      key: "team",
      icon: "UsersRound",
      group: "Management",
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
      group: "Management",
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
      group: "Management",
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
  { href: PLACEMENTS_STUDENT_DATA, label: "Student Data", key: "placement-student-data", icon: "BookUser" },
  { href: PLACEMENTS_COMPANIES, label: "Companies", key: "placement-companies", icon: "Building2" },
  {
    href: PLACEMENTS_DRIVES,
    label: "Placement Drives",
    key: "placement-drives",
    icon: "BriefcaseBusiness",
  },
  { href: PLACEMENTS_OFFERS, label: "Offers & Joining", key: "placement-offers", icon: "BadgeCheck" },
  { href: PLACEMENTS_REPORTS, label: "Reports", key: "placement-reports", icon: "ChartNoAxesCombined" },
  { href: PLACEMENTS_TEAM, label: "Team", key: "placement-team", icon: "UsersRound" },
];

export const placementsCoordinatorNavLinks: NavLink[] = [
  { href: PLACEMENTS_DASHBOARD, label: "Dashboard", key: "dashboard", icon: "LayoutDashboard" },
  { href: PLACEMENTS_STUDENT_DATA, label: "Student Data", key: "placement-student-data", icon: "BookUser" },
  { href: PLACEMENTS_COMPANIES, label: "Companies", key: "placement-companies", icon: "Building2" },
  {
    href: PLACEMENTS_DRIVES,
    label: "Placement Drives",
    key: "placement-drives",
    icon: "BriefcaseBusiness",
  },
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
