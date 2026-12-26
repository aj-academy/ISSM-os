import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  classifyPlacementIdentityEnsureFailure,
  classifyPlacementOpportunityFailure,
  isMissingPlacementRpc,
  placementIdentityEnsureFailureMessage,
  placementIdentityNotice,
  placementOpportunityFailureMessage,
} from "@/lib/placement/opportunity-read";
import {
  registrationListOffset,
  type RegistrationListQuery,
} from "@/lib/placement/registration-query";
import { sanitizeSearchTerm } from "@/lib/search";
import { registrationResponseSchema, zodFieldErrors } from "@/lib/validation/placement";
import {
  assertCanRespondToPlacementDrive,
  assertCanViewPlacementRegistrations,
} from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import { requireRole } from "@/server/authz/require-user";
import { writeAuditLog } from "@/server/audit/write-audit";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import type { RoleCode } from "@/types/roles";
import {
  currentPlacementJourneyIdentityId,
  journeyIdentityIdsMatchingSearch,
  journeyProfileLabel,
  loadPlacementJourneyStudentDisplays,
} from "@/server/services/placement/journey-student-display";
import { resolvePlacementSelectedCampusContext } from "@/server/services/placement/campus-scope";
import {
  type PlacementApplicationMethod,
  type PlacementJdSource,
  type PlacementRegistration,
  type PlacementRegistrationListItem,
  type PlacementRegistrationStatus,
} from "@/types/placement";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

type Authed = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

function assertDriveId(driveId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(driveId)) {
    throw new AppError("NOT_FOUND", "Drive was not found.");
  }
}

function mapRegistrationRpcError(error: { message?: string; code?: string } | null): never {
  const message = error?.message ?? "";
  if (message.includes("PLACEMENT_REGISTRATION_UNAUTHENTICATED")) {
    throw new AppError("UNAUTHENTICATED");
  }
  if (message.includes("PLACEMENT_REGISTRATION_INACTIVE")) {
    throw new AppError("FORBIDDEN", "This account is inactive.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_NOT_STUDENT")) {
    throw new AppError("FORBIDDEN", "Only a student can respond to a placement drive.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_STUDENT_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Student profile was not found.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_DRIVE_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Drive was not found.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_DRIVE_NOT_OPEN")) {
    throw new AppError("VALIDATION_ERROR", "This drive is not open for registration.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_NOT_OPEN")) {
    throw new AppError("VALIDATION_ERROR", "Registration has not opened yet.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_CLOSED")) {
    throw new AppError("VALIDATION_ERROR", "The registration deadline has passed.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_NOT_ELIGIBLE")) {
    throw new AppError("FORBIDDEN", "You are not eligible for this drive.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_ELIGIBILITY_STALE")) {
    throw new AppError("VALIDATION_ERROR", "Eligibility for this drive is no longer current.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_ALREADY_RESPONDED")) {
    throw new AppError("CONFLICT", "You have already responded to this drive.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_INVALID_RESPONSE")) {
    throw new AppError("VALIDATION_ERROR", "Choose Registered or Not interested.");
  }
  if (error?.code === "23505") {
    throw new AppError("CONFLICT", "You have already responded to this drive.");
  }
  throw new AppError("INTERNAL_ERROR");
}

function mapRegistration(row: Record<string, unknown>): PlacementRegistration {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    drive_id: String(row.drive_id),
    student_id: String(row.student_id),
    eligibility_generation_id: row.eligibility_generation_id
      ? String(row.eligibility_generation_id)
      : null,
    status: String(row.status) as PlacementRegistrationStatus,
    responded_at: String(row.responded_at),
    company_form_opened_at: row.company_form_opened_at
      ? String(row.company_form_opened_at)
      : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

async function loadStudentProfile(supabase: Authed, userId: string) {
  const { data, error } = await supabase
    .from("student_profiles")
    .select("id, institution_id, status, register_number, full_name")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    logger.error("Placement registration student profile lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return data;
}

export async function respondToPlacementDrive(input: unknown) {
  requireConfigured();
  const session = await requireRole(["STUDENT"]);
  assertCanRespondToPlacementDrive(session.roles);
  const parsed = registrationResponseSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const ensured = await supabase.rpc("ensure_own_placement_journey_identity");
  if (ensured.error) {
    const outcome = classifyPlacementIdentityEnsureFailure(ensured.error);
    if (outcome !== "continue") {
      logger.error("Placement identity ensure failed", { code: ensured.error.code });
      throw new AppError(
        outcome === "forbidden" ? "FORBIDDEN" : "INTERNAL_ERROR",
        placementIdentityEnsureFailureMessage(outcome),
      );
    }
  }
  const { data, error } = await supabase.rpc("respond_to_placement_drive", {
    p_drive_id: parsed.data.driveId,
    p_response: parsed.data.response,
  });
  if (error) {
    mapRegistrationRpcError(error);
  }
  return mapRegistration((data ?? {}) as Record<string, unknown>);
}

export async function getStudentPlacementRegistration(driveId: string) {
  requireConfigured();
  const session = await requireRole(["STUDENT"]);
  assertCanRespondToPlacementDrive(session.roles);
  assertDriveId(driveId);
  const supabase = await createAuthenticatedServerClient();
  const profile = await loadStudentProfile(supabase, session.user.id);
  if (!profile) {
    return null;
  }
  const identityId = await currentPlacementJourneyIdentityId(supabase, String(profile.id));
  const { data, error } = await supabase
    .from("placement_registrations")
    .select("*")
    .eq("drive_id", driveId)
    .eq("student_id", identityId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error) {
    logger.error("Placement registration self lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return data ? mapRegistration(data as Record<string, unknown>) : null;
}

export type StudentEligibleDriveRow = {
  drive_id: string;
  drive_code: string;
  title: string;
  company_name: string;
  job_role: string;
  job_location: string;
  work_mode: string;
  status: "OPEN";
  registration_opens_at: string | null;
  registration_deadline: string | null;
  drive_start_at: string | null;
  rule_version: number;
  is_eligible: boolean;
  existing_response: PlacementRegistrationStatus | null;
};

export type StudentOpportunityRead = {
  rows: StudentEligibleDriveRow[];
  identityNotice: string | null;
};

async function readOwnJourneyIdentityState(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
): Promise<string | null> {
  const { data, error } = await supabase.rpc("placement_own_journey_identity_state");
  if (error) {
    if (!isMissingPlacementRpc(error.code)) {
      logger.error("Placement identity state failed", { code: error.code });
    }
    return null;
  }
  return typeof data === "string" ? data : null;
}

export async function readStudentOpenOpportunities(): Promise<StudentOpportunityRead> {
  const rows = await listStudentEligibleOpenDrives();
  const supabase = await createAuthenticatedServerClient();
  const state = await readOwnJourneyIdentityState(supabase);
  return { rows, identityNotice: placementIdentityNotice(state) };
}

export async function listStudentEligibleOpenDrives() {
  requireConfigured();
  const session = await requireRole(["STUDENT"]);
  assertCanRespondToPlacementDrive(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const profile = await loadStudentProfile(supabase, session.user.id);
  if (!profile || profile.status !== "ACTIVE") {
    throw new AppError("FORBIDDEN", placementOpportunityFailureMessage("forbidden"));
  }

  const { data, error } = await supabase.rpc("list_own_placement_opportunities");
  if (error) {
    const kind = classifyPlacementOpportunityFailure(error.code);
    logger.error("Placement opportunity list failed", { code: error.code });
    throw new AppError(
      kind === "forbidden" ? "FORBIDDEN" : "INTERNAL_ERROR",
      placementOpportunityFailureMessage(kind),
    );
  }

  const rows = Array.isArray(data) ? data : [];
  return rows.map((row) => {
    const item = row as Record<string, unknown>;
    const response = item.existing_response;
    return {
      drive_id: String(item.drive_id),
      drive_code: String(item.drive_code ?? ""),
      title: String(item.title ?? ""),
      company_name: String(item.company_name ?? ""),
      job_role: String(item.job_role ?? ""),
      job_location: String(item.job_location ?? ""),
      work_mode: String(item.work_mode ?? ""),
      status: "OPEN" as const,
      registration_opens_at: item.registration_opens_at == null ? null : String(item.registration_opens_at),
      registration_deadline: item.registration_deadline == null ? null : String(item.registration_deadline),
      drive_start_at: item.drive_start_at == null ? null : String(item.drive_start_at),
      rule_version: Number(item.rule_version ?? 0),
      is_eligible: item.is_eligible === true,
      existing_response: response ? (String(response) as PlacementRegistrationStatus) : null,
    };
  });
}

export async function listPlacementRegistrations(query: RegistrationListQuery) {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanViewPlacementRegistrations(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const { campusId } = await resolvePlacementSelectedCampusContext(session, { supabase });
  const from = registrationListOffset(query);
  let request = supabase
    .from("placement_registrations")
    .select(
      "id, drive_id, student_id, status, responded_at, eligibility_generation_id, placement_drives(drive_code, title, placement_companies!placement_drives_company_id_fkey(company_name))",
      { count: "exact" },
    )
    .eq("institution_id", session.user.institution_id)
    .order(query.orderColumn, { ascending: query.ascending })
    .order("id", { ascending: true })
    .range(from, from + query.pageSize - 1);

  if (campusId) {
    request = request.eq("campus_id", campusId);
  }

  if (query.driveId) {
    assertDriveId(query.driveId);
    request = request.eq("drive_id", query.driveId);
  }
  if (query.filter !== "ALL") {
    request = request.eq("status", query.filter);
  }
  if (query.search) {
    const term = sanitizeSearchTerm(query.search);
    const identityIds = await journeyIdentityIdsMatchingSearch(
      supabase,
      session.user.institution_id,
      term,
    );
    if (identityIds.length === 0) return { items: [], total: 0 };
    request = request.in("student_id", identityIds);
  }

  const { data, error, count } = await request;
  if (error) {
    logger.error("Placement registration admin list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const displays = await loadPlacementJourneyStudentDisplays(
    supabase,
    session.user.institution_id,
    (data ?? []).map((row) => String(row.student_id)),
  );

  const items: PlacementRegistrationListItem[] = (data ?? []).map((row) => {
    const student = journeyProfileLabel(displays.get(String(row.student_id)));
    const nestedDrive = row.placement_drives as
      | {
          drive_code?: string;
          title?: string;
          placement_companies?: { company_name?: string } | { company_name?: string }[] | null;
        }
      | {
          drive_code?: string;
          title?: string;
          placement_companies?: { company_name?: string } | { company_name?: string }[] | null;
        }[]
      | null;
    const drive = Array.isArray(nestedDrive) ? nestedDrive[0] : nestedDrive;
    const nestedCompany = drive?.placement_companies ?? null;
    const company = Array.isArray(nestedCompany) ? nestedCompany[0] : nestedCompany;
    return {
      id: String(row.id),
      drive_id: String(row.drive_id),
      student_id: String(row.student_id),
      status: String(row.status) as PlacementRegistrationStatus,
      responded_at: String(row.responded_at),
      eligibility_generation_id: String(row.eligibility_generation_id),
      student_profiles: student
        ? {
            register_number: String(student.register_number ?? ""),
            full_name: String(student.full_name ?? ""),
          }
        : null,
      placement_drives: drive
        ? {
            drive_code: String(drive.drive_code ?? ""),
            title: String(drive.title ?? ""),
            placement_companies: company ? { company_name: String(company.company_name ?? "") } : null,
          }
        : null,
    };
  });
  return { items, total: count ?? 0 };
}

export type OwnPlacementDriveCard = {
  drive_id: string;
  company_name: string;
  title: string;
  job_role: string;
  job_location: string;
  work_mode: string;
  job_description: string | null;
  drive_start_at: string | null;
  status: string;
  registration_status: string;
};

export async function listOwnPlacementDriveCards() {
  requireConfigured();
  const session = await requireRole(["STUDENT"]);
  assertCanRespondToPlacementDrive(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_own_placement_drive_cards");
  if (error) {
    const kind = classifyPlacementOpportunityFailure(error.code);
    logger.error("Own placement drive cards failed", { code: error.code });
    throw new AppError(
      kind === "forbidden" ? "FORBIDDEN" : "INTERNAL_ERROR",
      kind === "forbidden"
        ? "You do not have access to placement opportunities."
        : "Your placement history could not be loaded. Please try again.",
    );
  }
  const rows = Array.isArray(data) ? data : [];
  return rows as OwnPlacementDriveCard[];
}

export type StudentOpportunityDetail = StudentEligibleDriveRow & {
  employment_type: string | null;
  ctc_min: number | string | null;
  ctc_max: number | string | null;
  ctc_currency: string | null;
  job_description: string | null;
  jd_source: PlacementJdSource;
  jd_pdf_file_name: string | null;
  application_method: PlacementApplicationMethod;
  company_application_url: string | null;
  company_form_opened_at: string | null;
  application_audience: string | null;
};

export async function getStudentOpportunityDetail(driveId: string): Promise<StudentOpportunityDetail> {
  requireConfigured();
  assertDriveId(driveId);
  const opportunities = await listStudentEligibleOpenDrives();
  const card = opportunities.find((row) => row.drive_id === driveId);
  if (!card) {
    throw new AppError("NOT_FOUND", "This opportunity is not available.");
  }

  const session = await requireRole(["STUDENT"]);
  const supabase = await createAuthenticatedServerClient();
  const profile = await loadStudentProfile(supabase, session.user.id);
  if (!profile || profile.status !== "ACTIVE") {
    throw new AppError("FORBIDDEN", "Only an active student can view opportunities.");
  }
  const identityId = await currentPlacementJourneyIdentityId(supabase, String(profile.id));
  const registration = await getStudentPlacementRegistration(driveId);

  // Student session auth + open-drive RLS — no service-role shortcut for opportunity reads.
  const { data: drive, error } = await supabase
    .from("placement_drives")
    .select(
      "id, institution_id, employment_type, ctc_min, ctc_max, ctc_currency, job_description, jd_source, jd_pdf_file_name, application_method, company_application_url, application_audience",
    )
    .eq("id", driveId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error) {
    logger.error("Student opportunity detail load failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!drive) {
    throw new AppError("NOT_FOUND", "This opportunity is not available.");
  }
  void identityId;

  return {
    ...card,
    existing_response: registration?.status ?? card.existing_response,
    employment_type: drive.employment_type ? String(drive.employment_type) : null,
    ctc_min: (drive.ctc_min as number | string | null) ?? null,
    ctc_max: (drive.ctc_max as number | string | null) ?? null,
    ctc_currency: drive.ctc_currency ? String(drive.ctc_currency) : null,
    job_description: drive.job_description ? String(drive.job_description) : null,
    jd_source: (drive.jd_source as PlacementJdSource | null) ?? "TYPED",
    jd_pdf_file_name: drive.jd_pdf_file_name ? String(drive.jd_pdf_file_name) : null,
    application_method: (drive.application_method as PlacementApplicationMethod | null) ?? "ISSM",
    company_application_url: drive.company_application_url
      ? String(drive.company_application_url)
      : null,
    company_form_opened_at: registration?.company_form_opened_at ?? null,
    application_audience: drive.application_audience ? String(drive.application_audience) : null,
  };
}

export async function listDriveCompanyFormOpenedStudentIds(driveId: string) {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanViewPlacementRegistrations(session.roles);
  assertDriveId(driveId);
  const supabase = await createAuthenticatedServerClient();
  const { campusId } = await resolvePlacementSelectedCampusContext(session, { supabase });
  let request = supabase
    .from("placement_registrations")
    .select("student_id")
    .eq("drive_id", driveId)
    .eq("institution_id", session.user.institution_id)
    .not("company_form_opened_at", "is", null);
  if (campusId) {
    request = request.eq("campus_id", campusId);
  }
  const { data, error } = await request;
  if (error) {
    logger.error("Company form opened list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map((row) => String(row.student_id));
}

export async function applyCompanyFormPlacementDrive(driveId: string) {
  requireConfigured();
  assertDriveId(driveId);
  const session = await requireRole(["STUDENT"]);
  assertCanRespondToPlacementDrive(session.roles);
  const detail = await getStudentOpportunityDetail(driveId);
  if (detail.application_method !== "COMPANY_FORM") {
    throw new AppError("VALIDATION_ERROR", "This opportunity uses the ISSM application flow.");
  }
  if (!detail.company_application_url) {
    throw new AppError("VALIDATION_ERROR", "Company application form is not configured.");
  }

  let registration = await getStudentPlacementRegistration(driveId);
  if (!registration) {
    registration = await respondToPlacementDrive({ driveId, response: "REGISTERED" });
  } else if (registration.status !== "REGISTERED") {
    throw new AppError("CONFLICT", "You have already responded to this drive.");
  }

  let openedAt = registration.company_form_opened_at ?? null;
  let recordedOpen = false;
  if (!openedAt) {
    const service = createServiceRoleClient();
    const now = new Date().toISOString();
    const { data, error } = await service
      .from("placement_registrations")
      .update({ company_form_opened_at: now })
      .eq("id", registration.id)
      .is("company_form_opened_at", null)
      .select("company_form_opened_at, campus_code, student_id, drive_id, status")
      .maybeSingle();
    if (error) {
      logger.error("Company form opened timestamp update failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR", "Could not record company form access.");
    }
    openedAt = data?.company_form_opened_at ? String(data.company_form_opened_at) : now;
    recordedOpen = Boolean(data?.company_form_opened_at);
    if (recordedOpen) {
      await writeAuditLog({
        institutionId: session.user.institution_id,
        actorUserId: session.user.id,
        actorRole: "STUDENT" as RoleCode,
        action: "PLACEMENT_COMPANY_FORM_OPENED",
        entityType: "PLACEMENT_REGISTRATION",
        entityId: registration.id,
        before: { company_form_opened_at: null },
        after: {
          company_form_opened_at: openedAt,
          drive_id: data?.drive_id ?? driveId,
          student_id: data?.student_id ?? registration.student_id,
          status: data?.status ?? registration.status,
          campus_code: data?.campus_code ?? null,
        },
        metadata: {
          module: "PLACEMENTS",
          drive_id: data?.drive_id ?? driveId,
          campus_code: data?.campus_code ?? null,
        },
      });
    }
  }

  return {
    companyApplicationUrl: detail.company_application_url,
    companyFormOpenedAt: openedAt,
    registrationId: registration.id,
  };
}
