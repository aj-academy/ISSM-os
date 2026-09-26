import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

function startOfUtcDay(date = new Date()) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function endOfUtcDay(date = new Date()) {
  const start = startOfUtcDay(date);
  return new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1);
}

export type AdmissionsFunnelStage = {
  key: string;
  label: string;
  count: number;
  conversionFromPrevious: number | null;
  conversionFromFirst: number | null;
};

export type AdmissionsCommandCenterMetrics = {
  kpis: {
    totalLeads: number;
    newLeads: number;
    applications: number;
    selected: number;
    offersIssued: number;
    confirmedAdmissions: number;
    pendingDocuments: number;
    pendingEligibility: number;
    upcomingInterviews: number;
    pendingHandovers: number;
  };
  queues: {
    followUpsToday: number;
    overdueFollowUps: number;
    unassignedLeads: number;
    upcomingInterviews: number;
    pendingOffers: number;
    recentConfirmations: number;
    openTasks: number;
    tasksDueToday: number;
    callbacksDue: number;
  };
  funnel: AdmissionsFunnelStage[];
  performancePlaceholders: Array<{
    title: string;
    reason: string;
  }>;
};

export async function getAdmissionsCommandCenterMetrics(): Promise<AdmissionsCommandCenterMetrics> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const todayStart = startOfUtcDay().toISOString();
  const todayEnd = endOfUtcDay().toISOString();
  const openLeadStatuses = ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"];
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const soon = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

  const [
    { count: totalLeads },
    { count: newLeads },
    { count: applications },
    { count: selected },
    { count: offersIssued },
    { count: confirmedAdmissions },
    { count: pendingEligibility },
    { count: upcomingInterviews },
    { count: pendingHandovers },
    { count: followUpsToday },
    { count: overdueFollowUps },
    { count: unassignedLeads },
    { count: pendingOffers },
    { count: recentConfirmations },
    { count: eligible },
    { count: interviewed },
    { count: offersTotal },
    { count: pendingDocuments },
    { count: openTasks },
    { count: tasksDueToday },
    { count: callbacksDue },
  ] = await Promise.all([
    supabase
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId),
    supabase
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("status", "NEW"),
    supabase
      .from("admission_applications")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId),
    supabase
      .from("admission_selection_decisions")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("decision", "SELECTED"),
    supabase
      .from("admission_offers")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("status", "ISSUED"),
    supabase
      .from("admission_confirmations")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("status", "CONFIRMED"),
    supabase
      .from("admission_eligibility_reviews")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .in("status", ["PENDING", "IN_REVIEW", "PENDING_INFORMATION"]),
    supabase
      .from("admission_interviews")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .in("status", ["SCHEDULED", "IN_PROGRESS"])
      .gte("scheduled_at", todayStart)
      .lte("scheduled_at", soon),
    supabase
      .from("admission_student_handovers")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .in("status", ["PENDING", "NEEDS_RETRY", "NEEDS_REVIEW", "FAILED"]),
    supabase
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .in("status", openLeadStatuses)
      .gte("next_follow_up_at", todayStart)
      .lte("next_follow_up_at", todayEnd),
    supabase
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .in("status", openLeadStatuses)
      .lt("next_follow_up_at", todayStart),
    supabase
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .in("status", openLeadStatuses)
      .is("assigned_to_user_id", null),
    supabase
      .from("admission_offers")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .in("status", ["DRAFT", "ISSUED"]),
    supabase
      .from("admission_confirmations")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("status", "CONFIRMED")
      .gte("confirmed_at", weekAgo),
    supabase
      .from("admission_eligibility_reviews")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .in("status", ["ELIGIBLE", "CONDITIONALLY_ELIGIBLE"]),
    supabase
      .from("admission_interviews")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("status", "COMPLETED"),
    supabase
      .from("admission_offers")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .in("status", ["ISSUED", "ACCEPTED", "DECLINED", "EXPIRED", "WITHDRAWN"]),
    // Documents pending review (uploaded / under review) — real table counts only.
    supabase
      .from("admission_application_documents")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .in("status", ["UPLOADED", "UNDER_REVIEW"]),
    // CRM Operations: open tasks (not yet completed/cancelled).
    supabase
      .from("admission_crm_tasks")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .in("status", ["OPEN", "IN_PROGRESS"]),
    // CRM Operations: tasks due today.
    supabase
      .from("admission_crm_tasks")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .in("status", ["OPEN", "IN_PROGRESS"])
      .gte("due_at", todayStart)
      .lte("due_at", todayEnd),
    // CRM Operations: callbacks due — OPEN scheduled CALL follow-ups due today.
    supabase
      .from("admission_lead_followups")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("status", "OPEN")
      .eq("follow_up_type", "CALL")
      .gte("due_at", todayStart)
      .lte("due_at", todayEnd),
  ]);

  const funnelCounts = {
    leads: totalLeads ?? 0,
    applications: applications ?? 0,
    eligible: eligible ?? 0,
    interviewed: interviewed ?? 0,
    selected: selected ?? 0,
    offers: offersTotal ?? 0,
    confirmed: confirmedAdmissions ?? 0,
  };

  const funnelOrder: Array<{ key: keyof typeof funnelCounts; label: string }> = [
    { key: "leads", label: "Leads" },
    { key: "applications", label: "Applications" },
    { key: "eligible", label: "Eligible" },
    { key: "interviewed", label: "Interviewed" },
    { key: "selected", label: "Selected" },
    { key: "offers", label: "Offers" },
    { key: "confirmed", label: "Confirmed" },
  ];

  const first = funnelCounts.leads;
  const funnel: AdmissionsFunnelStage[] = funnelOrder.map((stage, index) => {
    const count = funnelCounts[stage.key];
    const previous = index === 0 ? null : funnelCounts[funnelOrder[index - 1]!.key];
    return {
      key: stage.key,
      label: stage.label,
      count,
      conversionFromPrevious:
        previous === null || previous === 0 ? null : Math.round((count / previous) * 1000) / 10,
      conversionFromFirst: first === 0 ? null : Math.round((count / first) * 1000) / 10,
    };
  });

  return {
    kpis: {
      totalLeads: totalLeads ?? 0,
      newLeads: newLeads ?? 0,
      applications: applications ?? 0,
      selected: selected ?? 0,
      offersIssued: offersIssued ?? 0,
      confirmedAdmissions: confirmedAdmissions ?? 0,
      pendingDocuments: pendingDocuments ?? 0,
      pendingEligibility: pendingEligibility ?? 0,
      upcomingInterviews: upcomingInterviews ?? 0,
      pendingHandovers: pendingHandovers ?? 0,
    },
    queues: {
      followUpsToday: followUpsToday ?? 0,
      overdueFollowUps: overdueFollowUps ?? 0,
      unassignedLeads: unassignedLeads ?? 0,
      upcomingInterviews: upcomingInterviews ?? 0,
      pendingOffers: pendingOffers ?? 0,
      recentConfirmations: recentConfirmations ?? 0,
      openTasks: openTasks ?? 0,
      tasksDueToday: tasksDueToday ?? 0,
      callbacksDue: callbacksDue ?? 0,
    },
    funnel,
    performancePlaceholders: [
      {
        title: "Programme-wise Admissions",
        reason:
          "Requires an aggregated programme report query (not exposed as a dedicated service yet).",
      },
      {
        title: "Lead Source Performance",
        reason: "Requires source conversion analytics beyond current lead status counts.",
      },
      {
        title: "Counsellor Performance",
        reason: "Requires counsellor attribution metrics beyond assignment counts.",
      },
      {
        title: "Recent Activity",
        reason:
          "Follow-up/call/task activity now lives on the lead timeline and My Work queue; a cross-module (applications, interviews, offers) activity feed is not yet built.",
      },
    ],
  };
}
