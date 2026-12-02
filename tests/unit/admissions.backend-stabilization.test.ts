import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ADMISSION_DOMAIN_EVENT_TYPES } from "@/lib/admissions/domain-event-policy";
import { resolveInstitutionDateRange } from "@/lib/admissions/institution-date-range";
import {
  ADMISSION_LEAD_CONVERTIBLE_STATUSES,
  ADMISSION_LEAD_TRANSITIONS,
  ADMISSIONS_STAFF_ROLE_CAPABILITY_NOTES,
} from "@/types/admissions";
import { buildApplicationJourney } from "@/lib/admissions/application-journey";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("admissions backend stabilization", () => {
  it("pending documents KPI uses document_status + is_current", () => {
    const reporting = read("src/server/services/admissions/reporting/index.ts");
    expect(reporting).toContain('.in("document_status", ["UPLOADED", "UNDER_REVIEW"])');
    expect(reporting).toContain('.eq("is_current", true)');
    expect(reporting).not.toMatch(
      /admission_application_documents[\s\S]{0,120}\.in\("status", \["UPLOADED", "UNDER_REVIEW"\]\)/,
    );
  });

  it("manual createLead uses canonical intake resolve RPC", () => {
    const leads = read("src/server/services/admissions/leads.ts");
    expect(leads).toContain('rpc("admissions_create_staff_manual_lead"');
    expect(leads).toContain('outcome: "EXISTING_LEAD"');
    expect(leads).toContain('outcome: "AMBIGUOUS_DUPLICATE"');
    expect(leads).toContain("CreateAdmissionLeadResult");
  });

  it("lead convert contract matches SQL open statuses and excludes CONVERTED from status graph", () => {
    expect([...ADMISSION_LEAD_CONVERTIBLE_STATUSES]).toEqual([
      "NEW",
      "CONTACTED",
      "FOLLOW_UP",
      "QUALIFIED",
    ]);
    expect(ADMISSION_LEAD_TRANSITIONS.QUALIFIED).not.toContain("CONVERTED");
    expect(ADMISSION_LEAD_TRANSITIONS.NEW).not.toContain("CONVERTED");
    const leads = read("src/server/services/admissions/leads.ts");
    expect(leads).toContain("isAdmissionLeadConvertibleStatus");
  });

  it("institution timezone day bounds respect IST midnight", () => {
    // 2026-03-15 18:30 UTC == 2026-03-16 00:00 Asia/Kolkata
    const justAfterIstMidnight = new Date("2026-03-15T18:30:00.000Z");
    const range = resolveInstitutionDateRange({
      preset: "TODAY",
      timeZone: "Asia/Kolkata",
      now: justAfterIstMidnight,
    });
    expect(range.fromIso).toBe("2026-03-15T18:30:00.000Z");
    expect(range.toIso).toBe("2026-03-16T18:29:59.999Z");
    expect(range.usedFallbackUtc).toBe(false);

    const utcFallback = resolveInstitutionDateRange({
      preset: "TODAY",
      timeZone: null,
      now: new Date("2026-03-16T00:30:00.000Z"),
    });
    expect(utcFallback.usedFallbackUtc).toBe(true);
    expect(utcFallback.fromIso).toBe("2026-03-16T00:00:00.000Z");
  });

  it("source report pages aggregates and uses primary_source_id fallback", () => {
    const reporting = read("src/server/services/admissions/reporting/index.ts");
    expect(reporting).toContain("primary_source_id");
    expect(reporting).toContain("admission_lead_source_attributions");
    expect(reporting).toContain("closing_source_id");
    expect(reporting).toContain("touchpoints");
    expect(reporting).toContain("truncated: false");
    expect(reporting).toContain("pageSize = 1000");
  });

  it("documents reserved roles without inventing write grants", () => {
    expect(ADMISSIONS_STAFF_ROLE_CAPABILITY_NOTES.SELECTION_COORDINATOR).toMatch(/Reserved/i);
    expect(ADMISSIONS_STAFF_ROLE_CAPABILITY_NOTES.VENDOR_USER).toMatch(/Reserved/i);
    expect(ADMISSIONS_STAFF_ROLE_CAPABILITY_NOTES.MARKETING_USER).toMatch(/Reserved/i);
    expect(ADMISSIONS_STAFF_ROLE_CAPABILITY_NOTES.ADMISSIONS_AUDITOR).toMatch(/Reserved/i);
  });
});

describe("application journey derivation", () => {
  const baseApp = {
    id: "app-1",
    institution_id: "inst-1",
    applicant_id: "applicant-1",
    admission_program_offering_id: "off-1",
    application_number: "ISSM-ADM-2026-0001",
    status: "SUBMITTED" as const,
    submitted_at: "2026-01-01T00:00:00.000Z",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    created_by: null,
    updated_by: null,
    applicant: {
      id: "applicant-1",
      first_name: "A",
      middle_name: null,
      last_name: "B",
      email: null,
      mobile: "9800000001",
    },
    offering_label: "BBA",
  };

  const emptyPanels = {
    documentCompleteness: {
      requiredTotal: 1,
      requiredVerified: 0,
      requiredMissing: 1,
      requiredRejected: 0,
      requiredUnderReview: 0,
      state: "INCOMPLETE" as const,
      summary: "0 / 1 required verified",
    },
    eligibilityDetail: {
      review: null,
      rules: [],
      results: [],
      events: [],
      documentCompleteness: {
        requiredTotal: 1,
        requiredVerified: 0,
        requiredMissing: 1,
        requiredRejected: 0,
        requiredUnderReview: 0,
        state: "INCOMPLETE" as const,
        summary: "0 / 1",
      },
    },
    assessmentPanel: {
      mappings: [],
      attempts: [],
      eligibilityStatus: null,
      canSchedule: false,
    },
    interviewPanel: {
      rounds: [],
      interviews: [],
      eligibilityStatus: null,
      assessmentReady: false,
      canSchedule: false,
    },
    selectionPanel: {
      readiness: {
        applicationReady: true,
        documentsReady: false,
        eligibilityReady: false,
        assessmentReady: true,
        interviewReady: true,
        ready: false,
        applicationStatus: "SUBMITTED",
        documentsSummary: "",
        eligibilityStatus: null,
        eligibilityCondition: null,
        assessmentSummary: "",
        interviewSummary: "",
        interviewRecommendation: null,
        blockers: [],
      },
      decision: null,
      events: [],
      interviewRecommendation: null,
    },
    offerPanel: {
      offers: [],
      confirmation: null as never,
      selectionDecision: null,
    },
    confirmationPanel: {
      confirmation: null,
      events: [],
      readiness: null as never,
      canConfirm: false,
    },
    handoverPanel: {
      handover: null,
      events: [],
      mapping: null,
      readiness: null as never,
      canExecute: false,
    },
  };

  it("draft application stays on APPLICATION stage", () => {
    const journey = buildApplicationJourney({
      ...emptyPanels,
      application: { ...baseApp, status: "DRAFT", submitted_at: null } as never,
    });
    expect(journey.applicationStatus).toBe("DRAFT");
    expect(journey.currentStage).toBe("APPLICATION");
    expect(journey.admissionConfirmed).toBe(false);
    expect(journey.offerAccepted).toBe(false);
  });

  it("submitted incomplete docs points at DOCUMENTS", () => {
    const journey = buildApplicationJourney({
      ...emptyPanels,
      application: baseApp as never,
    });
    expect(journey.completedStages).toContain("APPLICATION");
    expect(journey.currentStage).toBe("DOCUMENTS");
  });

  it("distinguishes offer accepted from admission confirmed", () => {
    const journey = buildApplicationJourney({
      ...emptyPanels,
      application: baseApp as never,
      documentCompleteness: {
        ...emptyPanels.documentCompleteness,
        requiredVerified: 1,
        requiredMissing: 0,
        state: "COMPLETE",
        summary: "1 / 1",
      },
      eligibilityDetail: {
        ...emptyPanels.eligibilityDetail,
        review: { status: "ELIGIBLE" } as never,
      },
      selectionPanel: {
        ...emptyPanels.selectionPanel,
        decision: { decision: "SELECTED" } as never,
      },
      offerPanel: {
        ...emptyPanels.offerPanel,
        offers: [{ id: "offer-1", status: "ACCEPTED", offer_number: "O-1" } as never],
      },
      confirmationPanel: {
      confirmation: null,
      events: [],
      readiness: null as never,
      canConfirm: false,
    },
    });
    expect(journey.offerAccepted).toBe(true);
    expect(journey.admissionConfirmed).toBe(false);
    expect(journey.completedStages).toContain("OFFER");
    expect(journey.completedStages).not.toContain("CONFIRMATION");
  });
});

describe("student self-application foundation", () => {
  it("stores invitation token hash only and exposes public /apply route", () => {
    const migration = read(
      "supabase/migrations/20261004120000_admissions_self_apply_foundation.sql",
    );
    expect(migration).toContain("admission_application_invitations");
    expect(migration).toContain("token_hash");
    expect(migration).toContain("started_at");
    expect(migration).toContain("application_channel");
    expect(migration).toContain("APPLICATION_INVITED");
    expect(migration).toContain("APPLICATION_STARTED");

    expect(migration).toMatch(/APPLICATION_INVITED/);
    expect(migration).toMatch(/APPLICATION_STARTED/);
    // Latest domain-event type CHECK (includes Phase 1 counselling/fee/docs events).
    const latestTypesMigration = read(
      "supabase/migrations/20261009160000_admissions_comm_phase1_scheduling.sql",
    );
    const typeList =
      latestTypesMigration.match(
        /admission_domain_events_type_check check \(\s*event_type in \(([^)]*)\)/,
      )?.[1] ?? "";
    expect(typeList.split(",").map((s) => s.trim().replace(/'/g, "")).sort()).toEqual(
      [...ADMISSION_DOMAIN_EVENT_TYPES].sort(),
    );

    const invite = read("src/server/services/admissions/application-invitations.ts");
    expect(invite).toContain("sha256");
    expect(invite).toContain("token_hash");
    expect(invite).toContain("token_hash: tokenHash");
    expect(invite).not.toContain("token_hash: rawToken");

    const page = read("src/app/apply/[token]/page.tsx");
    expect(page).toContain("StudentApplyWorkspace");
    expect(page).not.toContain("AdmissionsChrome");
  });

  it("preserves application channel separately from acquisition source", () => {
    const student = read("src/server/services/admissions/student-application.ts");
    expect(student).toContain('application_channel: "WEBSITE"');
    expect(student).toContain("Do not force CONVERTED");
    expect(student).toContain("converted_application_id");
    expect(student).toContain("APPLICATION_SUBMITTED");
    expect(student).toContain('p_aggregate_type: "ADMISSION_APPLICATION"');
    expect(student).not.toContain('p_aggregate_type: "APPLICATION"');
    expect(student).toContain("assertInvitationOwnsApplication");
    expect(student).toContain("ADMISSION_APPLICATION_TRANSITIONS");
    expect(student).toContain("submit_admission_application");
    const invite = read("src/server/services/admissions/application-invitations.ts");
    expect(invite).not.toContain('p_aggregate_type: "APPLICATION"');
  });

  it("allows self-apply lead linkage without forcing CONVERTED", () => {
    const migration = read(
      "supabase/migrations/20261004133000_admissions_self_apply_lead_linkage.sql",
    );
    expect(migration).toContain("admission_leads_converted_consistency_check");
    expect(migration).toContain("converted_at is null");
    expect(migration).toContain("status is distinct from 'CONVERTED'");
  });
});
