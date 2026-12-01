/**
 * Mild showcase values for empty Command Center states.
 * Used only when live totals are empty so charts and cards render for UI review.
 * Never sent to APIs or written to the database.
 */

export const DASHBOARD_SHOWCASE = {
  totalLeads: 128,
  newLeads: 24,
  applications: 56,
  confirmed: 18,
  overdueFollowUps: 7,
  needsAttention: 12,
  unassignedLeads: 9,
  duplicateContacts: 5,
  readyToConfirm: 6,
  activeInJourney: 31,
  conversionPercent: 32.1,
  periodLabel: "Sample week",
  growth: [
    { key: "d1", label: "Mon", newLeads: 3, submittedApplications: 5, confirmedAdmissions: 1 },
    { key: "d2", label: "Tue", newLeads: 5, submittedApplications: 7, confirmedAdmissions: 2 },
    { key: "d3", label: "Wed", newLeads: 4, submittedApplications: 8, confirmedAdmissions: 2 },
    { key: "d4", label: "Thu", newLeads: 6, submittedApplications: 9, confirmedAdmissions: 3 },
    { key: "d5", label: "Fri", newLeads: 3, submittedApplications: 6, confirmedAdmissions: 2 },
    { key: "d6", label: "Sat", newLeads: 2, submittedApplications: 4, confirmedAdmissions: 1 },
    { key: "d7", label: "Sun", newLeads: 1, submittedApplications: 3, confirmedAdmissions: 1 },
  ],
  funnel: [
    { key: "applications" as const, label: "Applications", count: 56, conversionFromPrevious: null, conversionFromFirst: null, dropOffFromPrevious: null, href: "/admissions/applications" },
    { key: "ROUND_1_MET" as const, label: "R1 MET", count: 42, conversionFromPrevious: 75, conversionFromFirst: 75, dropOffFromPrevious: 14, href: "/admissions/applications?reachedRound=ROUND_1_MET" },
    { key: "ROUND_2_INTERVIEW" as const, label: "R2 Interview", count: 31, conversionFromPrevious: 73.8, conversionFromFirst: 55.4, dropOffFromPrevious: 11, href: "/admissions/applications?reachedRound=ROUND_2_INTERVIEW" },
    { key: "ROUND_3_COUNSELLING" as const, label: "R3 Counselling", count: 24, conversionFromPrevious: 77.4, conversionFromFirst: 42.9, dropOffFromPrevious: 7, href: "/admissions/applications?reachedRound=ROUND_3_COUNSELLING" },
    { key: "ROUND_4_FEES" as const, label: "R4 Fees", count: 20, conversionFromPrevious: 83.3, conversionFromFirst: 35.7, dropOffFromPrevious: 4, href: "/admissions/applications?reachedRound=ROUND_4_FEES" },
    { key: "ROUND_5_CONFIRMATION" as const, label: "R5 Confirmation", count: 18, conversionFromPrevious: 90, conversionFromFirst: 32.1, dropOffFromPrevious: 2, href: "/admissions/applications?reachedRound=ROUND_5_CONFIRMATION" },
  ],
  sources: [
    { source: "WEBSITE", leads: 48, applications: 22, confirmedAdmissions: 8 },
    { source: "COLLEGEDUNIA", leads: 31, applications: 14, confirmedAdmissions: 5 },
    { source: "SHIKSHA", leads: 27, applications: 11, confirmedAdmissions: 3 },
    { source: "OTHER", leads: 22, applications: 9, confirmedAdmissions: 2 },
  ],
  counsellors: [
    { counsellor: "Asha Menon", counsellorUserId: null, assignedLeads: 34, followUpsCompleted: 28, overdueFollowUps: 2, applications: 16, confirmedAdmissions: 7, conversionRate: 43.8 },
    { counsellor: "Rahul Iyer", counsellorUserId: null, assignedLeads: 29, followUpsCompleted: 21, overdueFollowUps: 3, applications: 13, confirmedAdmissions: 5, conversionRate: 38.5 },
    { counsellor: "Priya Nair", counsellorUserId: null, assignedLeads: 25, followUpsCompleted: 19, overdueFollowUps: 1, applications: 11, confirmedAdmissions: 4, conversionRate: 36.4 },
  ],
  programmes: [
    { programmeId: "", programme: "MBA Full-Time", leads: 44, applications: 21, confirmed: 8, conversionRate: 38.1 },
    { programmeId: "", programme: "BBA", leads: 36, applications: 17, confirmed: 5, conversionRate: 29.4 },
    { programmeId: "", programme: "PGDM", leads: 28, applications: 12, confirmed: 3, conversionRate: 25 },
  ],
  processQueue: [
    { key: "PRE_SCREENING", label: "Pre-Screening", value: 8, href: "/admissions/applications?businessRound=PRE_SCREENING" },
    { key: "ROUND_1_MET", label: "Interview", value: 11, href: "/admissions/applications?businessRound=ROUND_1_MET" },
    { key: "ROUND_3_COUNSELLING", label: "Counselling", value: 7, href: "/admissions/applications?businessRound=ROUND_3_COUNSELLING" },
    { key: "ROUND_4_FEES", label: "Fee Discussion", value: 5, href: "/admissions/applications?businessRound=ROUND_4_FEES" },
    { key: "ROUND_5_CONFIRMATION", label: "Confirmation", value: 4, href: "/admissions/applications?businessRound=ROUND_5_CONFIRMATION" },
    { key: "HANDOVER", label: "Handover", value: 2, href: "/admissions/applications?businessRound=HANDOVER" },
  ],
  aging: [
    {
      stageKey: "ROUND_2_INTERVIEW",
      stageLabel: "Interview",
      pending: 11,
      buckets: { "0_2": 4, "3_7": 5, "8_plus": 2 },
      href: "/admissions/applications?businessRound=ROUND_2_INTERVIEW",
    },
    {
      stageKey: "ROUND_3_COUNSELLING",
      stageLabel: "Counselling",
      pending: 7,
      buckets: { "0_2": 2, "3_7": 3, "8_plus": 2 },
      href: "/admissions/applications?businessRound=ROUND_3_COUNSELLING",
    },
    {
      stageKey: "ROUND_4_FEES",
      stageLabel: "Fee Discussion",
      pending: 5,
      buckets: { "0_2": 1, "3_7": 2, "8_plus": 2 },
      href: "/admissions/applications?businessRound=ROUND_4_FEES",
    },
  ],
  leadRisk: [
    {
      key: "unassigned_open",
      label: "Unassigned open leads",
      count: 9,
      severity: "urgent" as const,
      hint: "Assign a counsellor",
      href: "/admissions/leads?queue=UNASSIGNED",
    },
    {
      key: "overdue_followups",
      label: "Overdue follow-ups",
      count: 7,
      severity: "urgent" as const,
      hint: "Due before today",
      href: "/admissions/work?bucket=OVERDUE&activityType=FOLLOW_UP",
    },
    {
      key: "stale_new",
      label: "NEW leads older than 3 days",
      count: 5,
      severity: "warning" as const,
      hint: "Still in NEW status",
      href: "/admissions/leads?leadStatus=NEW",
    },
  ],
  communication: { pending: 3, failed: 1, href: "/admissions/settings" },
};

export function shouldUseDashboardShowcase(input: {
  totalLeads: number;
  applications: number;
  confirmed: number;
}): boolean {
  return input.totalLeads <= 0 && input.applications <= 0 && input.confirmed <= 0;
}
