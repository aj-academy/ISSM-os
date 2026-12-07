import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  resolveApplicationInvitationByToken,
  type ResolvedApplicationInvitation,
} from "@/server/services/admissions/application-invitations";
import {
  ADMISSION_APPLICATION_TRANSITIONS,
  type AdmissionApplicationStatus,
} from "@/types/admissions";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

/**
 * Draft/save/submit require the invitation to already be linked to this application.
 * Prevents a valid token from mutating another institution-scoped application id.
 */
function assertInvitationOwnsApplication(
  invitation: ResolvedApplicationInvitation,
  applicationId: string,
  applicantId: string,
) {
  if (!invitation.applicationId || invitation.applicationId !== applicationId) {
    throw new AppError("FORBIDDEN", "Invitation is not valid.");
  }
  if (invitation.applicantId && invitation.applicantId !== applicantId) {
    throw new AppError("FORBIDDEN", "Invitation is not valid.");
  }
}

/** Same transition graph as staff submitApplication (DRAFT → SUBMITTED). */
function assertStudentCanSubmitStatus(status: string) {
  const current = status as AdmissionApplicationStatus;
  if (!ADMISSION_APPLICATION_TRANSITIONS[current]?.includes("SUBMITTED")) {
    throw new AppError("VALIDATION_ERROR", "This application cannot be submitted.");
  }
}

export type StudentApplicationSession = {
  invitation: ResolvedApplicationInvitation;
  applicantId: string;
  applicationId: string;
  applicationNumber: string;
  status: "DRAFT" | "SUBMITTED" | "CANCELLED";
  applicationChannel: string | null;
  startedAt: string | null;
  submittedAt: string | null;
  readOnly: boolean;
};

type PersonalDraft = {
  firstName: string;
  middleName?: string | null;
  lastName: string;
  email?: string | null;
  mobile: string;
  dateOfBirth?: string | null;
  enquirySummary?: string | null;
};

async function emitEvent(input: {
  institutionId: string;
  eventType: string;
  aggregateId: string;
  eventKey: string;
  payload: Record<string, unknown>;
}) {
  const service = createServiceRoleClient();
  try {
    await service.rpc("admissions_emit_domain_event", {
      p_institution_id: input.institutionId,
      p_event_type: input.eventType,
      p_aggregate_type: "ADMISSION_APPLICATION",
      p_aggregate_id: input.aggregateId,
      p_event_key: input.eventKey,
      p_payload: input.payload,
    });
  } catch {
    // Optional until event-type constraint migrated.
  }
}

async function resolveOrCreateApplicant(
  invitation: ResolvedApplicationInvitation,
  person: PersonalDraft,
): Promise<string> {
  const service = createServiceRoleClient();
  const email = (person.email ?? invitation.email ?? "").trim().toLowerCase() || null;
  const mobile = person.mobile.trim();

  if (invitation.applicantId) {
    return invitation.applicantId;
  }

  // Canonical match: ACTIVE applicant same institution email+mobile.
  if (email) {
    const { data: byBoth } = await service
      .from("admission_applicants")
      .select("id, email, mobile, status")
      .eq("institution_id", invitation.institutionId)
      .eq("status", "ACTIVE")
      .ilike("email", email)
      .eq("mobile", mobile)
      .limit(2);
    if ((byBoth ?? []).length > 1) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Multiple applicant records match this identity. Please contact Admissions.",
      );
    }
    if (byBoth?.[0]?.id) return byBoth[0].id as string;
  }

  const { data: byMobile } = await service
    .from("admission_applicants")
    .select("id")
    .eq("institution_id", invitation.institutionId)
    .eq("status", "ACTIVE")
    .eq("mobile", mobile)
    .limit(2);
  const { data: byEmail } =
    email
      ? await service
          .from("admission_applicants")
          .select("id")
          .eq("institution_id", invitation.institutionId)
          .eq("status", "ACTIVE")
          .ilike("email", email)
          .limit(2)
      : { data: [] as { id: string }[] };

  const mobileIds = new Set((byMobile ?? []).map((r) => r.id as string));
  const emailIds = new Set((byEmail ?? []).map((r) => r.id as string));
  if (mobileIds.size === 1 && emailIds.size === 1) {
    const [m] = [...mobileIds];
    const [e] = [...emailIds];
    if (m !== e) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Mobile and email match different applicant records. Please contact Admissions.",
      );
    }
    return m!;
  }
  if (mobileIds.size === 1 && emailIds.size === 0) return [...mobileIds][0]!;
  if (emailIds.size === 1 && mobileIds.size === 0) return [...emailIds][0]!;
  if (mobileIds.size > 1 || emailIds.size > 1) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Multiple applicant records match this identity. Please contact Admissions.",
    );
  }

  const { data: created, error } = await service
    .from("admission_applicants")
    .insert({
      institution_id: invitation.institutionId,
      first_name: person.firstName.trim(),
      middle_name: person.middleName?.trim() || null,
      last_name: person.lastName.trim(),
      email,
      mobile,
      date_of_birth: person.dateOfBirth || null,
      status: "ACTIVE",
    })
    .select("id")
    .single();
  if (error || !created) {
    throw new AppError("INTERNAL_ERROR", "Unable to create applicant.");
  }
  return created.id as string;
}

async function linkLeadToSelfApplyApplication(input: {
  invitation: ResolvedApplicationInvitation;
  applicantId: string;
  applicationId: string;
}) {
  if (!input.invitation.leadId) return;
  const service = createServiceRoleClient();
  // Preserve acquisition source/owner/status. Link IDs only when still unlinked.
  // Do not force CONVERTED — staff conversion remains authoritative for status.
  const { data: lead, error: leadReadError } = await service
    .from("admission_leads")
    .select("id, assigned_to_user_id")
    .eq("id", input.invitation.leadId)
    .eq("institution_id", input.invitation.institutionId)
    .is("deleted_at", null)
    .maybeSingle();
  if (leadReadError) {
    throw new AppError("INTERNAL_ERROR", "Unable to link lead to application.");
  }

  const { error } = await service
    .from("admission_leads")
    .update({
      converted_applicant_id: input.applicantId,
      converted_application_id: input.applicationId,
    })
    .eq("id", input.invitation.leadId)
    .eq("institution_id", input.invitation.institutionId)
    .is("converted_application_id", null)
    .neq("status", "CONVERTED");
  if (error) {
    throw new AppError("INTERNAL_ERROR", "Unable to link lead to application.");
  }

  // Ownership follows the current lead assignee (trigger also covers converted linkage).
  const ownerId = lead?.assigned_to_user_id ? String(lead.assigned_to_user_id) : null;
  if (ownerId) {
    await service
      .from("admission_applications")
      .update({ assigned_to_user_id: ownerId })
      .eq("id", input.applicationId)
      .eq("institution_id", input.invitation.institutionId)
      .is("assigned_to_user_id", null);
  }
}

async function acceptInvitationForApplication(input: {
  invitation: ResolvedApplicationInvitation;
  applicantId: string;
  applicationId: string;
  emitStarted: boolean;
}) {
  const service = createServiceRoleClient();
  const now = new Date().toISOString();
  await service
    .from("admission_application_invitations")
    .update({
      applicant_id: input.applicantId,
      application_id: input.applicationId,
      status: "ACCEPTED",
      used_at: now,
    })
    .eq("id", input.invitation.invitationId)
    .eq("institution_id", input.invitation.institutionId)
    .in("status", ["PENDING", "ACCEPTED"]);

  await linkLeadToSelfApplyApplication({
    invitation: input.invitation,
    applicantId: input.applicantId,
    applicationId: input.applicationId,
  });

  if (input.emitStarted) {
    await emitEvent({
      institutionId: input.invitation.institutionId,
      eventType: "APPLICATION_STARTED",
      aggregateId: input.applicationId,
      eventKey: `APPLICATION_STARTED:${input.applicationId}`,
      payload: {
        invitation_id: input.invitation.invitationId,
        lead_id: input.invitation.leadId,
        application_channel: "WEBSITE",
      },
    });
  }
}

async function resolveOrCreateApplication(
  invitation: ResolvedApplicationInvitation,
  applicantId: string,
  offeringId: string,
): Promise<{ id: string; application_number: string; status: string; started_at: string | null; submitted_at: string | null; application_channel: string | null }> {
  const service = createServiceRoleClient();

  if (invitation.applicationId) {
    const { data: existing } = await service
      .from("admission_applications")
      .select("id, application_number, status, started_at, submitted_at, application_channel")
      .eq("id", invitation.applicationId)
      .eq("institution_id", invitation.institutionId)
      .maybeSingle();
    if (existing) {
      await acceptInvitationForApplication({
        invitation,
        applicantId,
        applicationId: existing.id as string,
        emitStarted: false,
      });
      return existing as never;
    }
  }

  const { data: active } = await service
    .from("admission_applications")
    .select("id, application_number, status, started_at, submitted_at, application_channel")
    .eq("institution_id", invitation.institutionId)
    .eq("applicant_id", applicantId)
    .eq("admission_program_offering_id", offeringId)
    .in("status", ["DRAFT", "SUBMITTED"])
    .maybeSingle();
  if (active) {
    await acceptInvitationForApplication({
      invitation,
      applicantId,
      applicationId: active.id as string,
      emitStarted: false,
    });
    return active as never;
  }

  // Allocate number via existing helper RPC when available.
  let applicationNumber = `ISSM-ADM-TMP-${Date.now()}`;
  try {
    const { data: number } = await service.rpc("admissions_next_application_number", {
      p_institution_id: invitation.institutionId,
    });
    if (typeof number === "string" && number.length > 0) applicationNumber = number;
  } catch {
    // fallback tmp number only if RPC unavailable in test
  }

  const now = new Date().toISOString();
  const { data: created, error } = await service
    .from("admission_applications")
    .insert({
      institution_id: invitation.institutionId,
      applicant_id: applicantId,
      admission_program_offering_id: offeringId,
      application_number: applicationNumber,
      status: "DRAFT",
      started_at: now,
      application_channel: "WEBSITE",
    })
    .select("id, application_number, status, started_at, submitted_at, application_channel")
    .single();
  if (error || !created) {
    throw new AppError("INTERNAL_ERROR", "Unable to start application.");
  }

  await acceptInvitationForApplication({
    invitation,
    applicantId,
    applicationId: created.id as string,
    emitStarted: true,
  });

  return created as never;
}

/**
 * Invitation-token authorization is primary (opaque token → hash lookup).
 * When an invitation email is stored, also require email consistency on the form.
 * This is NOT provider email verification / OTP / magic-link.
 */
function assertInvitationEmailConsistency(
  invitation: ResolvedApplicationInvitation,
  email: string | null | undefined,
) {
  const invited = invitation.email?.trim().toLowerCase() ?? "";
  const provided = email?.trim().toLowerCase() ?? "";
  if (invited && provided && invited !== provided) {
    throw new AppError("FORBIDDEN", "Email does not match this invitation.");
  }
  if (invited && !provided) {
    throw new AppError("VALIDATION_ERROR", "Enter the email address used for this invitation.", {
      fieldErrors: { email: "Required" },
    });
  }
}

export async function startStudentApplicationFromInvite(input: {
  token: string;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  email?: string | null;
  mobile: string;
  dateOfBirth?: string | null;
  offeringId?: string | null;
}): Promise<StudentApplicationSession> {
  requireConfigured();
  const invitation = await resolveApplicationInvitationByToken(input.token);
  assertInvitationEmailConsistency(invitation, input.email);

  const offeringId = input.offeringId ?? invitation.offeringId;
  if (!offeringId) {
    throw new AppError("VALIDATION_ERROR", "Select a programme offering to continue.");
  }

  const applicantId = await resolveOrCreateApplicant(invitation, {
    firstName: input.firstName,
    middleName: input.middleName,
    lastName: input.lastName,
    email: input.email,
    mobile: input.mobile,
    dateOfBirth: input.dateOfBirth,
  });
  const application = await resolveOrCreateApplication(invitation, applicantId, offeringId);

  return {
    invitation,
    applicantId,
    applicationId: application.id,
    applicationNumber: application.application_number,
    status: application.status as StudentApplicationSession["status"],
    applicationChannel: application.application_channel,
    startedAt: application.started_at,
    submittedAt: application.submitted_at,
    readOnly: application.status !== "DRAFT",
  };
}

export async function saveStudentApplicationDraft(input: {
  token: string;
  applicationId: string;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  email?: string | null;
  mobile: string;
  dateOfBirth?: string | null;
}): Promise<StudentApplicationSession> {
  requireConfigured();
  const invitation = await resolveApplicationInvitationByToken(input.token);
  assertInvitationEmailConsistency(invitation, input.email);
  const service = createServiceRoleClient();

  const { data: app } = await service
    .from("admission_applications")
    .select("id, applicant_id, application_number, status, started_at, submitted_at, application_channel")
    .eq("id", input.applicationId)
    .eq("institution_id", invitation.institutionId)
    .maybeSingle();
  if (!app) throw new AppError("NOT_FOUND", "Application was not found.");
  assertInvitationOwnsApplication(invitation, app.id as string, app.applicant_id as string);
  if (app.status !== "DRAFT") {
    return {
      invitation,
      applicantId: app.applicant_id as string,
      applicationId: app.id as string,
      applicationNumber: app.application_number as string,
      status: app.status as StudentApplicationSession["status"],
      applicationChannel: (app.application_channel as string | null) ?? null,
      startedAt: (app.started_at as string | null) ?? null,
      submittedAt: (app.submitted_at as string | null) ?? null,
      readOnly: true,
    };
  }

  await service
    .from("admission_applicants")
    .update({
      first_name: input.firstName.trim(),
      middle_name: input.middleName?.trim() || null,
      last_name: input.lastName.trim(),
      email: input.email?.trim().toLowerCase() || null,
      mobile: input.mobile.trim(),
      date_of_birth: input.dateOfBirth || null,
    })
    .eq("id", app.applicant_id)
    .eq("institution_id", invitation.institutionId);

  if (!app.started_at) {
    await service
      .from("admission_applications")
      .update({
        started_at: new Date().toISOString(),
        application_channel: app.application_channel ?? "WEBSITE",
      })
      .eq("id", app.id)
      .eq("institution_id", invitation.institutionId);
  }

  return {
    invitation,
    applicantId: app.applicant_id as string,
    applicationId: app.id as string,
    applicationNumber: app.application_number as string,
    status: "DRAFT",
    applicationChannel: (app.application_channel as string | null) ?? "WEBSITE",
    startedAt: (app.started_at as string | null) ?? new Date().toISOString(),
    submittedAt: null,
    readOnly: false,
  };
}

/**
 * Student submit intentionally does not call staff-only `submit_admission_application`
 * (writer-role gated). It preserves the same business rules via:
 * invitation-token authorization + invitation ownership + institution scope +
 * ADMISSION_APPLICATION_TRANSITIONS (DRAFT→SUBMITTED) + conditional DRAFT update +
 * submitted_at + APPLICATION_SUBMITTED domain event + idempotent re-submit.
 */
export async function submitStudentApplication(input: {
  token: string;
  applicationId: string;
  email?: string | null;
}): Promise<StudentApplicationSession> {
  requireConfigured();
  const invitation = await resolveApplicationInvitationByToken(input.token);
  assertInvitationEmailConsistency(invitation, input.email ?? invitation.email);
  const service = createServiceRoleClient();

  const { data: app } = await service
    .from("admission_applications")
    .select("id, applicant_id, application_number, status, started_at, submitted_at, application_channel")
    .eq("id", input.applicationId)
    .eq("institution_id", invitation.institutionId)
    .maybeSingle();
  if (!app) throw new AppError("NOT_FOUND", "Application was not found.");
  assertInvitationOwnsApplication(invitation, app.id as string, app.applicant_id as string);

  if (app.status === "SUBMITTED") {
    return {
      invitation,
      applicantId: app.applicant_id as string,
      applicationId: app.id as string,
      applicationNumber: app.application_number as string,
      status: "SUBMITTED",
      applicationChannel: (app.application_channel as string | null) ?? null,
      startedAt: (app.started_at as string | null) ?? null,
      submittedAt: (app.submitted_at as string | null) ?? null,
      readOnly: true,
    };
  }
  assertStudentCanSubmitStatus(app.status as string);

  const now = new Date().toISOString();
  const { data: updated, error } = await service
    .from("admission_applications")
    .update({
      status: "SUBMITTED",
      submitted_at: now,
      started_at: app.started_at ?? now,
      application_channel: app.application_channel ?? "WEBSITE",
    })
    .eq("id", app.id)
    .eq("institution_id", invitation.institutionId)
    .eq("status", "DRAFT")
    .select("id, applicant_id, application_number, status, started_at, submitted_at, application_channel")
    .single();
  if (error || !updated) {
    throw new AppError("INTERNAL_ERROR", "Unable to submit application.");
  }

  await emitEvent({
    institutionId: invitation.institutionId,
    eventType: "APPLICATION_SUBMITTED",
    aggregateId: updated.id as string,
    eventKey: `APPLICATION_SUBMITTED:${updated.id}`,
    payload: {
      invitation_id: invitation.invitationId,
      lead_id: invitation.leadId,
      application_channel: updated.application_channel ?? "WEBSITE",
    },
  });

  try {
    const { maybeEmitDocumentsRequiredAfterSubmission } = await import(
      "@/server/services/admissions/document-requests"
    );
    await maybeEmitDocumentsRequiredAfterSubmission({
      institutionId: invitation.institutionId,
      applicationId: updated.id as string,
    });
  } catch {
    // Communication is best-effort; submission already succeeded.
  }

  return {
    invitation,
    applicantId: updated.applicant_id as string,
    applicationId: updated.id as string,
    applicationNumber: updated.application_number as string,
    status: "SUBMITTED",
    applicationChannel: (updated.application_channel as string | null) ?? "WEBSITE",
    startedAt: (updated.started_at as string | null) ?? null,
    submittedAt: (updated.submitted_at as string | null) ?? null,
    readOnly: true,
  };
}

export async function getStudentApplicationByToken(token: string): Promise<{
  invitation: ResolvedApplicationInvitation;
  session: StudentApplicationSession | null;
}> {
  const invitation = await resolveApplicationInvitationByToken(token);
  if (!invitation.applicationId) {
    return { invitation, session: null };
  }
  const service = createServiceRoleClient();
  const { data: app } = await service
    .from("admission_applications")
    .select("id, applicant_id, application_number, status, started_at, submitted_at, application_channel")
    .eq("id", invitation.applicationId)
    .eq("institution_id", invitation.institutionId)
    .maybeSingle();
  if (!app) return { invitation, session: null };
  return {
    invitation,
    session: {
      invitation,
      applicantId: app.applicant_id as string,
      applicationId: app.id as string,
      applicationNumber: app.application_number as string,
      status: app.status as StudentApplicationSession["status"],
      applicationChannel: (app.application_channel as string | null) ?? null,
      startedAt: (app.started_at as string | null) ?? null,
      submittedAt: (app.submitted_at as string | null) ?? null,
      readOnly: app.status !== "DRAFT",
    },
  };
}
