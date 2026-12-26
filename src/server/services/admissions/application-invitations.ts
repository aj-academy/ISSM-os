import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { resolveAppUrl } from "@/lib/env/app-url";
import { requireAdmissionsApplicationsWriter } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { writeAuditLog } from "@/server/audit/write-audit";
import type { RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function hashToken(rawToken: string) {
  return createHash("sha256").update(rawToken).digest("hex");
}

function mintRawToken() {
  return randomBytes(32).toString("base64url");
}

export type CreateApplicationInvitationInput = {
  leadId?: string | null;
  applicantId?: string | null;
  applicationId?: string | null;
  admissionProgramOfferingId?: string | null;
  email?: string | null;
  expiresInHours?: number;
};

export type ApplicationInvitationCreateResult = {
  invitationId: string;
  applyUrl: string;
  expiresAt: string;
  /** Raw token returned once for delivery; never persisted. */
  rawToken: string;
};

export async function createApplicationInvitation(
  input: CreateApplicationInvitationInput,
): Promise<ApplicationInvitationCreateResult> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  if (!input.leadId && !input.applicantId && !input.applicationId) {
    throw new AppError("VALIDATION_ERROR", "Provide a lead, applicant, or application to invite.");
  }

  if (input.leadId) {
    const { data: lead } = await supabase
      .from("admission_leads")
      .select("id, email, status, admission_program_offering_id")
      .eq("id", input.leadId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (!lead) throw new AppError("NOT_FOUND", "Lead was not found.");
    if (!input.email) input.email = (lead.email as string | null) ?? null;
    if (!input.admissionProgramOfferingId) {
      input.admissionProgramOfferingId =
        (lead.admission_program_offering_id as string | null) ?? null;
    }
  }

  const hours = Math.min(Math.max(input.expiresInHours ?? 72, 1), 24 * 30);
  const expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
  const rawToken = mintRawToken();
  const tokenHash = hashToken(rawToken);

  const { data: row, error } = await supabase
    .from("admission_application_invitations")
    .insert({
      institution_id: institutionId,
      lead_id: input.leadId ?? null,
      applicant_id: input.applicantId ?? null,
      application_id: input.applicationId ?? null,
      admission_program_offering_id: input.admissionProgramOfferingId ?? null,
      email: input.email?.trim().toLowerCase() || null,
      token_hash: tokenHash,
      status: "PENDING",
      expires_at: expiresAt,
      created_by: ctx.session.user.id,
    })
    .select("id, expires_at")
    .single();
  if (error || !row) {
    throw new AppError("INTERNAL_ERROR", "Unable to create application invitation.");
  }

  try {
    const service = createServiceRoleClient();
    const aggregateType = input.applicationId
      ? "ADMISSION_APPLICATION"
      : input.leadId
        ? "ADMISSION_LEAD"
        : "ADMISSION_APPLICATION";
    const aggregateId = input.applicationId ?? input.leadId ?? input.applicantId;
    if (aggregateId) {
      await service.rpc("admissions_emit_domain_event", {
        p_institution_id: institutionId,
        p_event_type: "APPLICATION_INVITED",
        p_aggregate_type: aggregateType,
        p_aggregate_id: aggregateId,
        p_event_key: `APPLICATION_INVITED:${row.id}`,
        p_payload: {
          invitation_id: row.id,
          lead_id: input.leadId ?? null,
          applicant_id: input.applicantId ?? null,
          application_id: input.applicationId ?? null,
        },
      });
    }
  } catch {
    // Domain event optional if RPC/check not yet migrated.
  }

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "APPLICATION_INVITATION_CREATED",
    entityType: "ADMISSION_APPLICATION_INVITATION",
    entityId: row.id as string,
    before: null,
    after: { expires_at: expiresAt, lead_id: input.leadId ?? null },
  });

  const applyUrl = `${resolveAppUrl()}/apply/${rawToken}`;
  return {
    invitationId: row.id as string,
    applyUrl,
    expiresAt: row.expires_at as string,
    rawToken,
  };
}

export type ResolvedApplicationInvitation = {
  invitationId: string;
  institutionId: string;
  leadId: string | null;
  applicantId: string | null;
  applicationId: string | null;
  offeringId: string | null;
  email: string | null;
  status: string;
  expiresAt: string;
};

/**
 * Resolve invitation by raw token using service role (hash lookup).
 * Returns generic not-found for invalid/expired/revoked — no enumeration.
 */
export async function resolveApplicationInvitationByToken(
  rawToken: string,
): Promise<ResolvedApplicationInvitation> {
  requireConfigured();
  const token = rawToken?.trim() ?? "";
  if (token.length < 20) {
    throw new AppError("NOT_FOUND", "Invitation is not valid.");
  }
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("admission_application_invitations")
    .select(
      "id, institution_id, lead_id, applicant_id, application_id, admission_program_offering_id, email, status, expires_at",
    )
    .eq("token_hash", hashToken(token))
    .maybeSingle();
  if (error || !data) {
    throw new AppError("NOT_FOUND", "Invitation is not valid.");
  }
  if (data.status === "REVOKED" || data.status === "EXPIRED") {
    throw new AppError("NOT_FOUND", "Invitation is not valid.");
  }
  if (new Date(data.expires_at as string).getTime() < Date.now()) {
    await service
      .from("admission_application_invitations")
      .update({ status: "EXPIRED" })
      .eq("id", data.id)
      .eq("status", "PENDING");
    throw new AppError("NOT_FOUND", "Invitation is not valid.");
  }
  if (data.status !== "PENDING" && data.status !== "ACCEPTED") {
    throw new AppError("NOT_FOUND", "Invitation is not valid.");
  }
  return {
    invitationId: data.id as string,
    institutionId: data.institution_id as string,
    leadId: (data.lead_id as string | null) ?? null,
    applicantId: (data.applicant_id as string | null) ?? null,
    applicationId: (data.application_id as string | null) ?? null,
    offeringId: (data.admission_program_offering_id as string | null) ?? null,
    email: (data.email as string | null) ?? null,
    status: data.status as string,
    expiresAt: data.expires_at as string,
  };
}

export async function revokeApplicationInvitation(invitationId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase
    .from("admission_application_invitations")
    .update({
      status: "REVOKED",
      revoked_at: new Date().toISOString(),
    })
    .eq("id", invitationId)
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("status", "PENDING");
  if (error) throw new AppError("INTERNAL_ERROR");
}
