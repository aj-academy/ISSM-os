/**
 * Derives Admissions topbar / sidebar chrome from the current pathname.
 * Page-level AdmissionsChromeSync can override when query-dependent titles exist.
 */

export type AdmissionsChromeState = {
  pageTitle: string;
  pageSubtitle?: string;
  sidebarCurrent: string;
};

const ROUTE_CHROME: Array<{
  match: RegExp;
  chrome: AdmissionsChromeState;
}> = [
  {
    match: /^\/admissions\/dashboard\/?$/,
    chrome: {
      pageTitle: "Admissions",
      pageSubtitle: "Command Center",
      sidebarCurrent: "dashboard",
    },
  },
  {
    match: /^\/admissions\/leads(\/|$)/,
    chrome: { pageTitle: "Leads", pageSubtitle: "Counsellor CRM", sidebarCurrent: "leads" },
  },
  {
    match: /^\/admissions\/work(\/|$)/,
    chrome: { pageTitle: "My Work", pageSubtitle: "Follow-ups & tasks", sidebarCurrent: "work" },
  },
  {
    match: /^\/admissions\/calls(\/|$)/,
    chrome: { pageTitle: "Calls", pageSubtitle: "Call activity", sidebarCurrent: "calls" },
  },
  {
    match: /^\/admissions\/whatsapp(\/|$)/,
    // Lead Ops optional native inbox (sales counsellors use external wa.me).
    chrome: {
      pageTitle: "WhatsApp inbox",
      pageSubtitle: "Optional Lead Ops Cloud API inbox",
      sidebarCurrent: "whatsapp",
    },
  },
  {
    match: /^\/admissions\/applications(\/|$)/,
    chrome: {
      pageTitle: "Applications",
      pageSubtitle: "Application pipeline",
      sidebarCurrent: "applications",
    },
  },
  {
    match: /^\/admissions\/applicants(\/|$)/,
    chrome: {
      pageTitle: "Applicant",
      pageSubtitle: "Applicant profile",
      sidebarCurrent: "applications",
    },
  },
  {
    match: /^\/admissions\/queues\/documents/,
    chrome: {
      pageTitle: "Documents",
      pageSubtitle: "Document review queue",
      sidebarCurrent: "documents-queue",
    },
  },
  {
    match: /^\/admissions\/queues\/eligibility/,
    chrome: {
      pageTitle: "Eligibility",
      pageSubtitle: "Eligibility review queue",
      sidebarCurrent: "eligibility-queue",
    },
  },
  {
    match: /^\/admissions\/assessments(\/|$)/,
    chrome: {
      pageTitle: "Assessments",
      pageSubtitle: "Assessment Center",
      sidebarCurrent: "assessment-center",
    },
  },
  {
    match: /^\/admissions\/queues\/assessments/,
    chrome: {
      pageTitle: "Assessments",
      pageSubtitle: "Assessment queue",
      sidebarCurrent: "assessment-queue",
    },
  },
  {
    match: /^\/admissions\/interviews(\/|$)/,
    chrome: {
      pageTitle: "Interviews",
      pageSubtitle: "Interview schedule",
      sidebarCurrent: "interviews",
    },
  },
  {
    match: /^\/admissions\/counselling(\/|$)/,
    chrome: {
      pageTitle: "Counselling",
      pageSubtitle: "Manage student counselling sessions and follow-ups.",
      sidebarCurrent: "counselling",
    },
  },
  {
    match: /^\/admissions\/fees(\/|$)/,
    chrome: {
      pageTitle: "Fee Discussion",
      pageSubtitle: "Track student fee discussions and pending actions.",
      sidebarCurrent: "fees",
    },
  },
  {
    match: /^\/admissions\/selected(\/|$)/,
    chrome: {
      pageTitle: "Selected Students",
      pageSubtitle: "Track selected applicants awaiting admission confirmation.",
      sidebarCurrent: "selected",
    },
  },
  {
    match: /^\/admissions\/offers(\/|$)/,
    chrome: { pageTitle: "Offers", pageSubtitle: "Offer management", sidebarCurrent: "offers" },
  },
  {
    match: /^\/admissions\/confirmed(\/|$)/,
    chrome: {
      pageTitle: "Confirmed",
      pageSubtitle: "Admissions & handover",
      sidebarCurrent: "confirmed",
    },
  },
  {
    match: /^\/admissions\/team(\/|$)/,
    chrome: { pageTitle: "Team", pageSubtitle: "Staff & access", sidebarCurrent: "team" },
  },
  {
    match: /^\/admissions\/settings(\/|$)/,
    chrome: { pageTitle: "Settings", pageSubtitle: "Admissions setup", sidebarCurrent: "settings" },
  },
  {
    match: /^\/admissions\/admin(\/|$)/,
    chrome: { pageTitle: "Admin", pageSubtitle: "Admissions admin hub", sidebarCurrent: "admin" },
  },
  {
    match: /^\/admissions\/reports(\/|$)/,
    chrome: { pageTitle: "Reports", pageSubtitle: "Admissions analytics", sidebarCurrent: "reports" },
  },
  {
    match: /^\/admissions\/integrations(\/|$)/,
    chrome: {
      pageTitle: "Integrations",
      pageSubtitle: "Lead intake channels",
      sidebarCurrent: "integrations",
    },
  },
  {
    match: /^\/admissions\/imports(\/|$)/,
    chrome: { pageTitle: "Imports", pageSubtitle: "Bulk lead import", sidebarCurrent: "imports" },
  },
  {
    match: /^\/admissions\/automation(\/|$)/,
    chrome: {
      pageTitle: "Automation",
      pageSubtitle: "Rules & communications",
      sidebarCurrent: "automation",
    },
  },
];

export function deriveAdmissionsChrome(pathname: string): AdmissionsChromeState {
  for (const route of ROUTE_CHROME) {
    if (route.match.test(pathname)) return route.chrome;
  }
  return {
    pageTitle: "Admissions",
    pageSubtitle: undefined,
    sidebarCurrent: "dashboard",
  };
}
