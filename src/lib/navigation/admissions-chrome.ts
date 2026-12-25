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
    chrome: { pageTitle: "Leads", sidebarCurrent: "leads" },
  },
  {
    match: /^\/admissions\/deletion-requests(\/|$)/,
    chrome: { pageTitle: "Deletion Requests", sidebarCurrent: "deletion-requests" },
  },
  {
    match: /^\/admissions\/duplicates(\/|$)/,
    chrome: { pageTitle: "Duplicate Leads", sidebarCurrent: "duplicates" },
  },
  {
    match: /^\/admissions\/work(\/|$)/,
    chrome: { pageTitle: "My Work", sidebarCurrent: "work" },
  },
  {
    match: /^\/admissions\/calls(\/|$)/,
    chrome: { pageTitle: "Calls", sidebarCurrent: "calls" },
  },
  {
    match: /^\/admissions\/whatsapp(\/|$)/,
    chrome: {
      pageTitle: "WhatsApp Campaigns",
      pageSubtitle: "Optional Lead Ops Cloud API inbox",
      sidebarCurrent: "whatsapp-campaigns",
    },
  },
  {
    match: /^\/admissions\/communications\/email-campaigns(\/|$)/,
    chrome: { pageTitle: "Email Campaigns", sidebarCurrent: "email-campaigns" },
  },
  {
    match: /^\/admissions\/communications\/email-automation(\/|$)/,
    chrome: { pageTitle: "Email Automation", sidebarCurrent: "email-automation" },
  },
  {
    match: /^\/admissions\/communications\/whatsapp-campaigns(\/|$)/,
    chrome: { pageTitle: "WhatsApp Campaigns", sidebarCurrent: "whatsapp-campaigns" },
  },
  {
    match: /^\/admissions\/communications\/whatsapp-automation(\/|$)/,
    chrome: { pageTitle: "WhatsApp Automation", sidebarCurrent: "whatsapp-automation" },
  },
  {
    match: /^\/admissions\/communications(\/|$)/,
    chrome: { pageTitle: "Communications", sidebarCurrent: "email-campaigns" },
  },
  {
    match: /^\/admissions\/applications(\/|$)/,
    chrome: {
      pageTitle: "Applications",
      sidebarCurrent: "applications",
    },
  },
  {
    match: /^\/admissions\/applicants(\/|$)/,
    chrome: {
      pageTitle: "Applicant",
      sidebarCurrent: "applications",
    },
  },
  {
    match: /^\/admissions\/queues\/documents/,
    chrome: {
      pageTitle: "Documents",
      sidebarCurrent: "documents-queue",
    },
  },
  {
    match: /^\/admissions\/queues\/eligibility/,
    chrome: {
      pageTitle: "Eligibility",
      sidebarCurrent: "eligibility-queue",
    },
  },
  {
    match: /^\/admissions\/assessments(\/|$)/,
    chrome: {
      pageTitle: "Assessments",
      sidebarCurrent: "assessment-center",
    },
  },
  {
    match: /^\/admissions\/queues\/assessments/,
    chrome: {
      pageTitle: "Assessments",
      sidebarCurrent: "assessment-queue",
    },
  },
  {
    match: /^\/admissions\/interviews(\/|$)/,
    chrome: {
      pageTitle: "Interviews",
      sidebarCurrent: "interviews",
    },
  },
  {
    match: /^\/admissions\/counselling(\/|$)/,
    chrome: {
      pageTitle: "Counselling",
      sidebarCurrent: "counselling",
    },
  },
  {
    match: /^\/admissions\/fees(\/|$)/,
    chrome: {
      pageTitle: "Fee Discussion",
      sidebarCurrent: "fees",
    },
  },
  {
    match: /^\/admissions\/selected(\/|$)/,
    chrome: {
      pageTitle: "Selected Students",
      sidebarCurrent: "selected",
    },
  },
  {
    match: /^\/admissions\/offers(\/|$)/,
    chrome: { pageTitle: "Offers", sidebarCurrent: "offers" },
  },
  {
    match: /^\/admissions\/confirmed(\/|$)/,
    chrome: {
      pageTitle: "Confirmed",
      sidebarCurrent: "confirmed",
    },
  },
  {
    match: /^\/admissions\/team(\/|$)/,
    chrome: { pageTitle: "Team", sidebarCurrent: "team" },
  },
  {
    match: /^\/admissions\/notifications(\/|$)/,
    chrome: {
      pageTitle: "Notifications",
      pageSubtitle: "Admissions alerts and updates",
      sidebarCurrent: "notifications",
    },
  },
  {
    match: /^\/admissions\/settings\/notifications(\/|$)/,
    chrome: {
      pageTitle: "Notification Settings",
      pageSubtitle: "Preferences and push devices",
      sidebarCurrent: "settings",
    },
  },
  {
    match: /^\/admissions\/settings(\/|$)/,
    chrome: { pageTitle: "Settings", sidebarCurrent: "settings" },
  },
  {
    match: /^\/admissions\/admin(\/|$)/,
    chrome: { pageTitle: "Admin", sidebarCurrent: "admin" },
  },
  {
    match: /^\/admissions\/reports(\/|$)/,
    chrome: { pageTitle: "Reports", sidebarCurrent: "reports" },
  },
  {
    match: /^\/admissions\/integrations(\/|$)/,
    chrome: {
      pageTitle: "Integrations",
      sidebarCurrent: "integrations",
    },
  },
  {
    match: /^\/admissions\/imports(\/|$)/,
    chrome: { pageTitle: "Imports", sidebarCurrent: "imports" },
  },
  {
    match: /^\/admissions\/automation(\/|$)/,
    chrome: {
      pageTitle: "Email Automation",
      sidebarCurrent: "email-automation",
    },
  },
  {
    match: /^\/admissions\/email-center(\/|$)/,
    chrome: {
      pageTitle: "Email Campaigns",
      sidebarCurrent: "email-campaigns",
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
