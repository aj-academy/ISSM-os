import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  evaluateManualStudentRecordDispatch,
  isManualStudentRecordJob,
  studentRecordStageStillRelevant,
} from "@/lib/admissions/manual-student-email-revalidation";
import { resolveStudentEmailSchedule } from "@/lib/admissions/student-email-schedule";
import {
  assertCanRunBulkEmailCampaigns,
  assertCanSendStudentRecordEmail,
  assertCanWriteCustomEmailContent,
  assertStaffCommunicationGrantChange,
  officialStudentEmailTemplateScope,
  pendingStudentEmailCancelMode,
  resolveStudentCommunicationCapabilities,
} from "@/lib/admissions/student-communication-permissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const NOW = Date.parse("2026-10-21T12:00:00.000Z");

describe("staff communication grant precedence", () => {
  it("lets an admin grant override a counsellor deny, and lets the override beat a role default", () => {
    const denied = resolveStudentCommunicationCapabilities({ canManageLeadOps: false });
    expect(denied.canSendStudentRecordEmail).toBe(false);
    const granted = resolveStudentCommunicationCapabilities({
      canManageLeadOps: false,
      overrides: [
        { capability: "send_individual", allowed: true },
        { capability: "use_templates", allowed: true },
        { capability: "schedule", allowed: true },
      ],
    });
    expect(granted.canSendStudentRecordEmail).toBe(true);
    expect(granted.canUseApprovedEmailTemplates).toBe(true);
    expect(granted.canScheduleStudentRecordEmail).toBe(true);
    expect(granted.canRunBulkEmailCampaigns).toBe(false);
    expect(granted.canManageCommunicationPermissions).toBe(false);

    const leadOpsDenied = resolveStudentCommunicationCapabilities({
      canManageLeadOps: true,
      overrides: [{ capability: "send_individual", allowed: false }],
    });
    expect(leadOpsDenied.canSendStudentRecordEmail).toBe(false);
    expect(leadOpsDenied.canScheduleStudentRecordEmail).toBe(true);
  });

  it("rejects self-grant, counsellor grant management, and manage_grants escalation", () => {
    expect(() =>
      assertStaffCommunicationGrantChange({
        actorUserId: "counsellor",
        targetUserId: "counsellor",
        actorCanManageGrants: false,
        capability: "send_individual",
        allowed: true,
        targetRoleCanManageGrants: false,
      }),
    ).toThrow(AppError);
    expect(() =>
      assertStaffCommunicationGrantChange({
        actorUserId: "admin",
        targetUserId: "admin",
        actorCanManageGrants: true,
        capability: "write_custom",
        allowed: true,
        targetRoleCanManageGrants: true,
      }),
    ).toThrow(/own communication permissions/);
    expect(() =>
      assertStaffCommunicationGrantChange({
        actorUserId: "admin",
        targetUserId: "counsellor",
        actorCanManageGrants: true,
        capability: "manage_grants",
        allowed: true,
        targetRoleCanManageGrants: false,
      }),
    ).toThrow(/cannot be given/);
    expect(() =>
      assertStaffCommunicationGrantChange({
        actorUserId: "manager",
        targetUserId: "counsellor",
        actorCanManageGrants: false,
        capability: "send_individual",
        allowed: true,
        targetRoleCanManageGrants: false,
      }),
    ).toThrow(AppError);
  });

  it("cancels pending jobs when send is revoked and only future jobs when schedule alone is revoked", () => {
    const counsellorGranted = resolveStudentCommunicationCapabilities({
      canManageLeadOps: false,
      overrides: [
        { capability: "send_individual", allowed: true },
        { capability: "use_templates", allowed: true },
        { capability: "schedule", allowed: true },
      ],
    });
    const sendRevoked = resolveStudentCommunicationCapabilities({
      canManageLeadOps: false,
      overrides: [
        { capability: "send_individual", allowed: false },
        { capability: "use_templates", allowed: true },
        { capability: "schedule", allowed: true },
      ],
    });
    const scheduleRevoked = resolveStudentCommunicationCapabilities({
      canManageLeadOps: false,
      overrides: [
        { capability: "send_individual", allowed: true },
        { capability: "use_templates", allowed: true },
        { capability: "schedule", allowed: false },
      ],
    });
    expect(pendingStudentEmailCancelMode(counsellorGranted, sendRevoked)).toBe("ALL_PENDING");
    expect(pendingStudentEmailCancelMode(counsellorGranted, scheduleRevoked)).toBe("FUTURE_ONLY");
    expect(pendingStudentEmailCancelMode(counsellorGranted, counsellorGranted)).toBe("NONE");
  });

  it("denies custom content and bulk unless an explicit override allows them", () => {
    const leadOps = resolveStudentCommunicationCapabilities({ canManageLeadOps: true });
    expect(() => assertCanWriteCustomEmailContent(leadOps)).toThrow(AppError);
    expect(() => assertCanRunBulkEmailCampaigns(leadOps)).toThrow(AppError);
    const counsellor = resolveStudentCommunicationCapabilities({
      canManageLeadOps: false,
      isAdmissionsCounsellor: true,
    });
    expect(() => assertCanWriteCustomEmailContent(counsellor)).toThrow(AppError);
    const customLeadOps = resolveStudentCommunicationCapabilities({
      canManageLeadOps: true,
      overrides: [{ capability: "write_custom", allowed: true }],
    });
    expect(customLeadOps.canWriteCustomEmailContent).toBe(true);
    expect(() => assertCanWriteCustomEmailContent(customLeadOps)).not.toThrow();
    const customCounsellor = resolveStudentCommunicationCapabilities({
      canManageLeadOps: false,
      isAdmissionsCounsellor: true,
      overrides: [{ capability: "write_custom", allowed: true }],
    });
    expect(customCounsellor.canWriteCustomEmailContent).toBe(true);
    expect(customCounsellor.canRunBulkEmailCampaigns).toBe(false);
    const deniedOverride = resolveStudentCommunicationCapabilities({
      canManageLeadOps: true,
      overrides: [{ capability: "write_custom", allowed: false }],
    });
    expect(() => assertCanWriteCustomEmailContent(deniedOverride)).toThrow(AppError);
  });

  it("keeps grant rows institution-scoped and refuses cross-institution override application", () => {
    const grants = read("src/server/services/admissions/communications/staff-communication-grants.ts");
    const overrides = read(
      "src/server/services/admissions/communications/staff-communication-overrides.ts",
    );
    expect(grants).toContain("ctx.session.user.institution_id");
    expect(grants).toContain('.eq("institution_id", institutionId)');
    expect(overrides).toContain('.eq("institution_id", institutionId)');
    expect(overrides).toContain('.eq("staff_user_id", staffUserId)');
    // Capability resolution itself is role/override only; institution isolation is
    // enforced when loading/storing grants (session institution, never client-supplied).
    const foreignGrant = resolveStudentCommunicationCapabilities({
      canManageLeadOps: false,
      isAdmissionsCounsellor: true,
      // A grant minted for another institution must not be passed in by the client;
      // empty/missing overrides leave custom content denied.
      overrides: [],
    });
    expect(foreignGrant.canWriteCustomEmailContent).toBe(false);
    expect(() => assertCanWriteCustomEmailContent(foreignGrant)).toThrow(AppError);
  });

  it("keeps official MET, interview, offer and fee templates behind a separate scope", () => {
    expect(officialStudentEmailTemplateScope("MET_INVITE")).toBe("MET");
    expect(officialStudentEmailTemplateScope("INTERVIEW_SCHEDULED")).toBe("INTERVIEW");
    expect(officialStudentEmailTemplateScope("OFFER_ISSUED")).toBe("OFFER");
    expect(officialStudentEmailTemplateScope("FEE_DISCUSSION_SCHEDULED")).toBe("FINANCIAL");
    expect(officialStudentEmailTemplateScope("DOCUMENTS_REQUIRED")).toBeNull();
  });
});

describe("manual student-record worker revalidation", () => {
  const due = {
    status: "PROCESSING",
    scheduledForIso: "2026-10-21T11:00:00.000Z",
    createdAtIso: "2026-10-21T10:00:00.000Z",
    nowMs: NOW,
    createdByUserId: "actor-1",
    canSend: true,
    canUseTemplates: true,
    canSchedule: true,
    assignmentOk: true,
    stageOk: true,
    recipientOk: true,
    duplicate: false,
  };

  it("does not treat automation or diagnostic jobs as manual student-record mail", () => {
    expect(isManualStudentRecordJob({ trigger_source: "AUTOMATION", idempotency_key: "event:1" })).toBe(
      false,
    );
    expect(
      isManualStudentRecordJob({ trigger_source: "MANUAL", idempotency_key: "qa-diagnostic:1" }),
    ).toBe(false);
    expect(
      isManualStudentRecordJob({
        trigger_source: "MANUAL",
        idempotency_key: "student-record:abc",
      }),
    ).toBe(true);
  });

  it("suppresses a revoked sender, an unassigned student, a stale stage, and a future send", () => {
    expect(evaluateManualStudentRecordDispatch({ ...due, canSend: false }).dispatch).toBe(false);
    expect(evaluateManualStudentRecordDispatch({ ...due, assignmentOk: false })).toMatchObject({
      category: "ASSIGNMENT_CHANGED",
    });
    expect(evaluateManualStudentRecordDispatch({ ...due, stageOk: false })).toMatchObject({
      category: "STAGE_INVALID",
    });
    expect(
      evaluateManualStudentRecordDispatch({
        ...due,
        scheduledForIso: "2026-10-21T13:00:00.000Z",
      }),
    ).toMatchObject({ category: "NOT_DUE" });
    expect(evaluateManualStudentRecordDispatch({ ...due, createdByUserId: null })).toMatchObject({
      category: "ACTOR_UNKNOWN",
    });
    expect(evaluateManualStudentRecordDispatch(due).dispatch).toBe(true);
  });

  it("requires schedule permission only when the job was queued for later", () => {
    expect(
      evaluateManualStudentRecordDispatch({
        ...due,
        createdAtIso: "2026-10-21T11:00:00.000Z",
        scheduledForIso: "2026-10-21T11:00:30.000Z",
        canSchedule: false,
      }).dispatch,
    ).toBe(true);
    expect(
      evaluateManualStudentRecordDispatch({ ...due, canSchedule: false }),
    ).toMatchObject({ category: "PERMISSION_REVOKED" });
  });

  it("invalidates a lead-stage message after conversion and an application-stage message after cancellation", () => {
    expect(studentRecordStageStillRelevant({ stage: "LEAD", leadStatus: "FOLLOW_UP" }).ok).toBe(true);
    expect(studentRecordStageStillRelevant({ stage: "LEAD", leadStatus: "CONVERTED" }).ok).toBe(false);
    expect(
      studentRecordStageStillRelevant({ stage: "APPLICATION", applicationStatus: "CANCELLED" }).ok,
    ).toBe(false);
    expect(
      studentRecordStageStillRelevant({ stage: "APPLICATION", applicationStatus: "SUBMITTED" }).ok,
    ).toBe(true);
  });

  it("still requires an explicit schedule and a real institution timezone", () => {
    expect(() =>
      resolveStudentEmailSchedule({
        mode: "SCHEDULE",
        civilDateTime: "",
        timeZone: "Asia/Kolkata",
        nowMs: NOW,
      }),
    ).toThrow(AppError);
    expect(() =>
      resolveStudentEmailSchedule({
        mode: "SCHEDULE",
        civilDateTime: "2026-10-22T09:30",
        timeZone: "",
        nowMs: NOW,
      }),
    ).toThrow(/timezone/i);
    expect(
      resolveStudentEmailSchedule({
        mode: "SEND_NOW",
        civilDateTime: "2026-10-22T09:30",
        timeZone: "Asia/Kolkata",
        nowMs: NOW,
      }),
    ).toBeNull();
  });
});

describe("communication grant migration and existing safeguards", () => {
  it("denies authenticated writes, scopes rows to the institution, and leaves automation jobs alone", () => {
    const sql = read("supabase/migrations/20261024140000_admission_staff_communication_grants.sql");
    expect(sql).toContain("force row level security");
    expect(sql).toContain("revoke all on table public.admission_staff_communication_overrides");
    expect(sql).not.toMatch(/for insert[\s\S]{0,80}to authenticated/i);
    expect(sql).toContain("institution_id = public.current_app_user_institution_id()");
    expect(sql).toContain("trigger_source = 'MANUAL'");
    expect(sql).toContain("student-record:%");
    expect(sql).toContain("grant execute");
    expect(sql).toContain("to service_role");
    const worker = read("src/server/services/admissions/communications/worker.ts");
    expect(worker).toContain("isManualStudentRecordJob");
    expect(worker).toContain("revalidateClaimedManualStudentEmail");
    const service = read("src/server/services/admissions/communications/student-record-email.ts");
    expect(service).toContain("customEmail: null");
    expect(service).toContain("authorized: ctx");
    expect(() => assertCanSendStudentRecordEmail(
      resolveStudentCommunicationCapabilities({ canManageLeadOps: false }),
    )).toThrow(AppError);
  });

  it("keeps SMTP diagnostics and staff-invite fail-closed behavior in place", () => {
    const diagnostics = read("src/lib/admissions/communications/email-diagnostics-policy.ts");
    expect(diagnostics).toContain("qa-diagnostic:");
    expect(diagnostics).toContain("admission@issm.in");
    const invite = read("src/server/services/user-provisioning/provision.ts");
    expect(invite).toContain("INVITE_EMAIL_DELIVERY_FAILED");
    expect(invite).not.toMatch(/admin\.createUser\s*\(/);
    const grants = read("src/server/services/admissions/communications/staff-communication-grants.ts");
    expect(grants).toContain("ctx.session.user.institution_id");
    expect(grants).not.toContain("formData");
  });

  it("lists and verifies staff through the authenticated client, not service_role SELECT", () => {
    const grants = read("src/server/services/admissions/communications/staff-communication-grants.ts");
    const page = read(
      "src/app/(protected)/admissions/settings/communication-permissions/page.tsx",
    );
    expect(grants).toContain('createAuthenticatedServerClient');
    expect(grants).toMatch(
      /listStaffCommunicationPermissions[\s\S]*createAuthenticatedServerClient/,
    );
    expect(grants).toMatch(
      /setStaffCommunicationOverride[\s\S]*createAuthenticatedServerClient[\s\S]*admissions_staff_memberships/,
    );
    // Writes still go through the service_role security-definer RPC only.
    expect(grants).toContain('rpc("admissions_apply_staff_communication_override"');
    expect(grants).toContain("createServiceRoleClient");
    expect(page).toContain("canManageCommunicationPermissions");
    expect(page).toContain("redirect(\"/unauthorized\")");
  });

  it("keeps write_custom deny-by-default for Lead Ops and counsellors", () => {
    const leadOps = resolveStudentCommunicationCapabilities({ canManageLeadOps: true });
    const counsellor = resolveStudentCommunicationCapabilities({
      canManageLeadOps: false,
      isAdmissionsCounsellor: true,
    });
    expect(leadOps.canManageCommunicationPermissions).toBe(true);
    expect(leadOps.canWriteCustomEmailContent).toBe(false);
    expect(counsellor.canManageCommunicationPermissions).toBe(false);
    expect(counsellor.canWriteCustomEmailContent).toBe(false);
    expect(() => assertCanWriteCustomEmailContent(leadOps)).toThrow(AppError);
    expect(() => assertCanWriteCustomEmailContent(counsellor)).toThrow(AppError);
  });
});
