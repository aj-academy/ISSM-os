import "server-only";

import { collectBoundedPages, BoundedPageFetchError } from "@/lib/admissions/bounded-page-fetch";
import {
  OFFER_LIST_BATCH_SIZE,
  OFFER_UNIVERSITY_UNSET,
  offerMatchesListFilters,
  presentOfferForList,
} from "@/lib/admissions/offer-list";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionOfferAcceptSchema,
  admissionOfferCreateSchema,
  admissionOfferIdSchema,
  admissionOfferListFilterSchema,
  admissionOfferReasonSchema,
  admissionOfferReissueSchema,
  admissionOfferUpdateDraftSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsOfferManager,
  requireAdmissionsUser,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  OFFERING_PROGRAMME_SELECT,
  offeringProgrammeLabel,
  type OfferingProgrammeEmbed,
  type OfferingProgrammeRow,
} from "@/server/services/admissions/offering-programme";
import {
  isAdmissionOfferLogicallyExpired,
  type AdmissionApplicationOfferPanel,
  type AdmissionConfirmationReadiness,
  type AdmissionOffer,
  type AdmissionOfferEvent,
  type AdmissionOfferStatus,
  type AdmissionSelectionDecisionStatus,
} from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

function parseOrThrow<T>(
  schema: {
    safeParse: (
      input: unknown,
    ) => { success: true; data: T } | { success: false; error: import("zod").ZodError };
  },
  input: unknown,
) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  return parsed.data;
}

function mapWriteError(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  if (message.includes("ADMISSIONS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Offer was not found.");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions offer mutation failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

async function audit(
  session: AdmissionsAccessContext["session"],
  action: string,
  entityId: string,
  before?: Record<string, unknown> | null,
  after?: Record<string, unknown> | null,
) {
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: (session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action,
    entityType: "ADMISSION_OFFER",
    entityId,
    before,
    after,
  });
}

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function applicantDisplayName(applicant: {
  first_name?: string;
  middle_name?: string | null;
  last_name?: string;
} | null) {
  if (!applicant) return "";
  return [applicant.first_name, applicant.middle_name, applicant.last_name]
    .filter((part) => !!part && String(part).trim().length > 0)
    .join(" ");
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatLetterDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export type OfferLetterSnapshot = {
  offer_number: string;
  version?: number | null;
  valid_until?: string | null;
  issued_at?: string | null;
  conditions_text?: string | null;
  instructions_text?: string | null;
  snapshot_applicant_name?: string | null;
  snapshot_application_number?: string | null;
  snapshot_programme_name?: string | null;
  snapshot_intake_name?: string | null;
  snapshot_cycle_name?: string | null;
  snapshot_institution_name?: string | null;
  snapshot_awarding_university_name?: string | null;
  snapshot_awarding_university_code?: string | null;
};

export function buildOfferLetterHtml(snapshot: OfferLetterSnapshot): string {
  const institution = escapeHtml(snapshot.snapshot_institution_name?.trim() || "Institution");
  const applicant = escapeHtml(snapshot.snapshot_applicant_name?.trim() || "Applicant");
  const applicationNumber = escapeHtml(
    snapshot.snapshot_application_number?.trim() || "—",
  );
  const programme = escapeHtml(snapshot.snapshot_programme_name?.trim() || "Programme");
  const awardingUniversity = escapeHtml(
    snapshot.snapshot_awarding_university_name?.trim() || "—",
  );
  const intake = escapeHtml(snapshot.snapshot_intake_name?.trim() || "—");
  const cycle = escapeHtml(snapshot.snapshot_cycle_name?.trim() || "—");
  const offerNumber = escapeHtml(snapshot.offer_number);
  const version = snapshot.version != null ? String(snapshot.version) : "1";
  const validUntil = escapeHtml(formatLetterDate(snapshot.valid_until ?? null));
  const issuedAt = escapeHtml(formatLetterDate(snapshot.issued_at ?? null));
  const conditions = snapshot.conditions_text?.trim()
    ? escapeHtml(snapshot.conditions_text.trim()).replaceAll("\n", "<br />")
    : "None.";
  const instructions = snapshot.instructions_text?.trim()
    ? escapeHtml(snapshot.instructions_text.trim()).replaceAll("\n", "<br />")
    : "Please follow the institution admission confirmation process.";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Offer of Admission — ${offerNumber}</title>
  <style>
    body { font-family: Georgia, "Times New Roman", serif; color: #1a1a1a; line-height: 1.5; margin: 2rem; }
    h1 { font-size: 1.5rem; margin-bottom: 0.25rem; }
    .meta { color: #555; font-size: 0.95rem; margin-bottom: 1.5rem; }
    .section { margin: 1.25rem 0; }
    .label { font-weight: 700; }
  </style>
</head>
<body>
  <h1>Offer of Admission</h1>
  <p class="meta">${institution}</p>
  <div class="section">
    <p><span class="label">Offer number:</span> ${offerNumber} (version ${escapeHtml(version)})</p>
    <p><span class="label">Issued:</span> ${issuedAt}</p>
    <p><span class="label">Valid until:</span> ${validUntil}</p>
  </div>
  <div class="section">
    <p>Dear ${applicant},</p>
    <p>
      We are pleased to offer you admission to <strong>${programme}</strong>
      (Awarding University: <strong>${awardingUniversity}</strong>)
      for intake <strong>${intake}</strong> (${cycle}), under application
      <strong>${applicationNumber}</strong>.
    </p>
    <p><span class="label">Programme:</span> ${programme}</p>
    <p><span class="label">Awarding University:</span> ${awardingUniversity}</p>
  </div>
  <div class="section">
    <p class="label">Conditions</p>
    <p>${conditions}</p>
  </div>
  <div class="section">
    <p class="label">Instructions</p>
    <p>${instructions}</p>
  </div>
  <div class="section">
    <p>This letter is the durable record of the offer. Acceptance must be recorded in the admissions system before the validity deadline.</p>
  </div>
</body>
</html>`;
}

function toIsoValidUntil(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new AppError("VALIDATION_ERROR", "Enter a valid offer validity date and time.");
  }
  return date.toISOString();
}

type OfferJoinRow = AdmissionOffer & {
  admission_applications?:
    | {
        application_number: string;
        admission_applicants?:
          | { first_name: string; middle_name: string | null; last_name: string }
          | { first_name: string; middle_name: string | null; last_name: string }[]
          | null;
      }
    | {
        application_number: string;
        admission_applicants?:
          | { first_name: string; middle_name: string | null; last_name: string }
          | { first_name: string; middle_name: string | null; last_name: string }[]
          | null;
      }[]
    | null;
  admission_program_offerings?: OfferingProgrammeEmbed;
};

function mapOfferRow(row: OfferJoinRow): AdmissionOffer {
  const application = one(row.admission_applications);
  const applicant = one(application?.admission_applicants);
  const programme = offeringProgrammeLabel(row.admission_program_offerings);
  const {
    admission_applications: _a,
    admission_program_offerings: _o,
    ...rest
  } = row;
  return {
    ...(rest as AdmissionOffer),
    application_number:
      application?.application_number ?? rest.snapshot_application_number ?? null,
    applicant_name:
      applicantDisplayName(applicant) || rest.snapshot_applicant_name || null,
    programme_code: programme.code,
    programme_name: programme.name ?? rest.snapshot_programme_name ?? null,
  };
}

const OFFER_LIST_SELECT = `
  *,
  admission_applications!admission_offers_application_id_fkey!inner (
    application_number,
    admission_applicants!admission_applications_applicant_id_fkey!inner (first_name, middle_name, last_name)
  ),
  admission_program_offerings!admission_offers_admission_program_offering_id_fkey (
    ${OFFERING_PROGRAMME_SELECT}
  )
`;

async function applyLogicalExpiry(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  offer: AdmissionOffer,
): Promise<AdmissionOffer> {
  if (!isAdmissionOfferLogicallyExpired(offer)) return offer;
  const { data, error } = await supabase.rpc("admission_offer_apply_logical_expiry", {
    p_offer_id: offer.id,
  });
  if (error) mapWriteError(error);
  const row = (Array.isArray(data) ? data[0] : data) as AdmissionOffer | null;
  return row ?? { ...offer, status: "EXPIRED" as AdmissionOfferStatus };
}

async function loadSnapshotForLetter(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  offer: AdmissionOffer,
): Promise<OfferLetterSnapshot> {
  if (
    offer.snapshot_applicant_name &&
    offer.snapshot_application_number &&
    offer.snapshot_programme_name
  ) {
    return {
      offer_number: offer.offer_number,
      version: offer.version,
      valid_until: offer.valid_until,
      issued_at: offer.issued_at,
      conditions_text: offer.conditions_text,
      instructions_text: offer.instructions_text,
      snapshot_applicant_name: offer.snapshot_applicant_name,
      snapshot_application_number: offer.snapshot_application_number,
      snapshot_programme_name: offer.snapshot_programme_name,
      snapshot_intake_name: offer.snapshot_intake_name,
      snapshot_cycle_name: offer.snapshot_cycle_name,
      snapshot_institution_name: offer.snapshot_institution_name,
      snapshot_awarding_university_name: offer.snapshot_awarding_university_name,
      snapshot_awarding_university_code: offer.snapshot_awarding_university_code,
    };
  }

  const { data: application } = await supabase
    .from("admission_applications")
    .select(
      `
      application_number,
      admission_applicants!admission_applications_applicant_id_fkey!inner (first_name, middle_name, last_name),
      admission_program_offerings!admission_applications_admission_program_offering_id_fkey!inner (
        ${OFFERING_PROGRAMME_SELECT},
        admission_intakes!admission_program_offerings_admission_intake_id_fkey!inner (
          name,
          admission_cycles!admission_intakes_admission_cycle_id_fkey!inner (name)
        )
      )
    `,
    )
    .eq("id", offer.application_id)
    .eq("institution_id", institutionId)
    .maybeSingle();

  const { data: institution } = await supabase
    .from("institutions")
    .select("name")
    .eq("id", institutionId)
    .maybeSingle();

  const applicant = one(
    application?.admission_applicants as
      | { first_name: string; middle_name: string | null; last_name: string }
      | { first_name: string; middle_name: string | null; last_name: string }[]
      | null
      | undefined,
  );
  type SnapshotOffering = OfferingProgrammeRow & {
    admission_intakes?:
      | { name: string; admission_cycles?: { name: string } | { name: string }[] | null }
      | { name: string; admission_cycles?: { name: string } | { name: string }[] | null }[]
      | null;
  };
  const offeringEmbed = application?.admission_program_offerings as
    | SnapshotOffering
    | SnapshotOffering[]
    | null
    | undefined;
  const offering = one(offeringEmbed);
  const programme = offeringProgrammeLabel(offeringEmbed);
  const intake = one(offering?.admission_intakes);
  const cycle = one(intake?.admission_cycles);

  return {
    offer_number: offer.offer_number,
    version: offer.version,
    valid_until: offer.valid_until,
    issued_at: offer.issued_at ?? new Date().toISOString(),
    conditions_text: offer.conditions_text,
    instructions_text: offer.instructions_text,
    snapshot_applicant_name: applicantDisplayName(applicant),
    snapshot_application_number: application?.application_number ?? null,
    snapshot_programme_name: programme.name,
    snapshot_intake_name: intake?.name ?? null,
    snapshot_cycle_name: cycle?.name ?? null,
    snapshot_institution_name: institution?.name ?? null,
    snapshot_awarding_university_name: offer.snapshot_awarding_university_name,
    snapshot_awarding_university_code: offer.snapshot_awarding_university_code,
  };
}

function mapBoundedOfferFetchFailure(error: unknown): never {
  if (error instanceof BoundedPageFetchError) {
    logger.error("Admissions offer bounded fetch failed", {
      message: error.message,
      code: error.causeError?.code ?? error.code,
      details: error.causeError?.details ?? null,
      hint: error.causeError?.hint ?? null,
    });
  }
  throw new AppError("INTERNAL_ERROR");
}

export async function listOffers(filters: unknown = {}): Promise<AdmissionOffer[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const data = parseOrThrow(admissionOfferListFilterSchema, filters ?? {});
  const supabase = await createAuthenticatedServerClient();

  // University is the stored offer column. Status stays in memory so logical
  // expiry can move ISSUED rows into EXPIRED before the status chip applies.
  let expectedTotal: number | null = null;
  {
    let countQuery = supabase
      .from("admission_offers")
      .select(OFFER_LIST_SELECT, { count: "estimated", head: true })
      .eq("institution_id", institutionId);
    if (data.awardingUniversityId === OFFER_UNIVERSITY_UNSET) {
      countQuery = countQuery.is("awarding_university_id", null);
    } else if (data.awardingUniversityId) {
      countQuery = countQuery.eq("awarding_university_id", data.awardingUniversityId);
    }
    const { count, error } = await countQuery;
    if (error) {
      logger.error("Admissions offer list count failed", {
        code: error.code ?? "UNKNOWN",
        message: error.message,
        details: error.details,
        hint: error.hint,
      });
      throw new AppError("INTERNAL_ERROR");
    }
    expectedTotal = typeof count === "number" ? count : null;
  }

  let rows: OfferJoinRow[] = [];
  try {
    rows = await collectBoundedPages<OfferJoinRow>(
      async (from, to) => {
        let query = supabase
          .from("admission_offers")
          .select(OFFER_LIST_SELECT)
          .eq("institution_id", institutionId)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false });
        if (data.awardingUniversityId === OFFER_UNIVERSITY_UNSET) {
          query = query.is("awarding_university_id", null);
        } else if (data.awardingUniversityId) {
          query = query.eq("awarding_university_id", data.awardingUniversityId);
        }
        const { data: pageRows, error } = await query.range(from, to);
        if (error) {
          return {
            rows: [],
            error: {
              code: error.code,
              message: error.message,
              details: error.details,
              hint: error.hint,
            },
          };
        }
        return { rows: (pageRows ?? []) as OfferJoinRow[] };
      },
      { pageSize: OFFER_LIST_BATCH_SIZE, expectedTotal },
    );
  } catch (error) {
    mapBoundedOfferFetchFailure(error);
  }

  // List path: apply logical expiry in-memory only (no per-row RPC). Persist via detail/mutation.
  const offers = rows.map((row) => {
    const mapped = mapOfferRow(row);
    if (!isAdmissionOfferLogicallyExpired(mapped)) return mapped;
    return presentOfferForList(mapped);
  });

  return offers.filter((offer) =>
    offerMatchesListFilters(offer, {
      status: data.status,
      search: data.search,
      expiringSoon: data.expiringSoon,
    }),
  );
}

export async function listApplicationOffers(
  applicationId: string,
): Promise<AdmissionOffer[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data, error } = await supabase
    .from("admission_offers")
    .select(OFFER_LIST_SELECT)
    .eq("institution_id", institutionId)
    .eq("application_id", applicationId)
    .order("version", { ascending: false });
  if (error) throw new AppError("INTERNAL_ERROR");

  return (data ?? []).map((row) => {
    const mapped = mapOfferRow(row as OfferJoinRow);
    if (!isAdmissionOfferLogicallyExpired(mapped)) return mapped;
    return { ...mapped, status: "EXPIRED" as AdmissionOfferStatus };
  });
}

export type AdmissionOfferDetail = {
  offer: AdmissionOffer;
  events: AdmissionOfferEvent[];
  letterHtml: string;
};

export async function getOffer(offerId: string): Promise<AdmissionOfferDetail> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: row, error } = await supabase
    .from("admission_offers")
    .select(OFFER_LIST_SELECT)
    .eq("id", offerId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!row) throw new AppError("NOT_FOUND", "Offer was not found.");

  let offer = mapOfferRow(row as OfferJoinRow);
  offer = await applyLogicalExpiry(supabase, offer);

  const { data: events, error: eventsError } = await supabase
    .from("admission_offer_events")
    .select("*")
    .eq("institution_id", institutionId)
    .eq("offer_id", offer.id)
    .order("performed_at", { ascending: false });
  if (eventsError) throw new AppError("INTERNAL_ERROR");

  const letterHtml =
    offer.letter_html?.trim() ||
    buildOfferLetterHtml(await loadSnapshotForLetter(supabase, institutionId, offer));

  return {
    offer,
    events: (events ?? []) as AdmissionOfferEvent[],
    letterHtml,
  };
}

export async function createOffer(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsOfferManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionOfferCreateSchema, {
    applicationId: raw.applicationId,
    validUntil: raw.validUntil,
    conditionsText: raw.conditionsText,
    instructionsText: raw.instructionsText,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase.rpc("create_admission_offer", {
    p_application_id: data.applicationId,
    p_valid_until: toIsoValidUntil(data.validUntil),
    p_conditions_text: data.conditionsText ?? null,
    p_instructions_text: data.instructionsText ?? null,
  });
  if (error) mapWriteError(error);
  return (Array.isArray(row) ? row[0] : row) as AdmissionOffer;
}

export async function updateDraftOffer(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsOfferManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionOfferUpdateDraftSchema, {
    id: raw.id,
    validUntil: raw.validUntil,
    conditionsText: raw.conditionsText,
    instructionsText: raw.instructionsText,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("admission_offers")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Offer was not found.");
  if (before.status !== "DRAFT") {
    throw new AppError("VALIDATION_ERROR", "Only draft offers can be updated.");
  }

  const { data: row, error } = await supabase
    .from("admission_offers")
    .update({
      valid_until: toIsoValidUntil(data.validUntil),
      conditions_text: data.conditionsText ?? null,
      instructions_text: data.instructionsText ?? null,
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error);

  await audit(
    ctx.session,
    "OFFER_DRAFT_UPDATED",
    row!.id,
    {
      id: before.id,
      valid_until: before.valid_until,
      conditions_text: before.conditions_text,
      instructions_text: before.instructions_text,
    },
    {
      id: row!.id,
      valid_until: row!.valid_until,
      conditions_text: row!.conditions_text,
      instructions_text: row!.instructions_text,
    },
  );
  return row as AdmissionOffer;
}

export async function issueOffer(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsOfferManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionOfferIdSchema, { id: raw.id });
  const supabase = await createAuthenticatedServerClient();

  const { data: before } = await supabase
    .from("admission_offers")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Offer was not found.");
  if (before.status !== "DRAFT" && before.status !== "ISSUED") {
    throw new AppError("VALIDATION_ERROR", "Only draft offers can be issued.");
  }

  const snapshot = await loadSnapshotForLetter(
    supabase,
    ctx.session.user.institution_id,
    before as AdmissionOffer,
  );
  const letterHtml = buildOfferLetterHtml({
    ...snapshot,
    issued_at: snapshot.issued_at ?? new Date().toISOString(),
  });

  const { data: row, error } = await supabase.rpc("issue_admission_offer", {
    p_offer_id: data.id,
    p_letter_html: letterHtml,
  });
  if (error) mapWriteError(error);
  const issued = (Array.isArray(row) ? row[0] : row) as AdmissionOffer;

  // Rebuild from authoritative post-issue snapshot when available.
  if (
    issued.snapshot_applicant_name &&
    (!issued.letter_html || issued.letter_html !== letterHtml)
  ) {
    const rebuilt = buildOfferLetterHtml(issued);
    if (rebuilt !== issued.letter_html) {
      const { data: updated, error: updateError } = await supabase
        .from("admission_offers")
        .update({ letter_html: rebuilt, updated_by: ctx.session.user.id })
        .eq("id", issued.id)
        .eq("institution_id", ctx.session.user.institution_id)
        .select("*")
        .single();
      if (!updateError && updated) return updated as AdmissionOffer;
    }
  }

  return issued;
}

export async function acceptOffer(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsOfferManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionOfferAcceptSchema, {
    id: raw.id,
    remarks: raw.remarks,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase.rpc("accept_admission_offer", {
    p_offer_id: data.id,
    p_remarks: data.remarks ?? null,
  });
  if (error) mapWriteError(error);
  return (Array.isArray(row) ? row[0] : row) as AdmissionOffer;
}

export async function declineOffer(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsOfferManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionOfferReasonSchema, {
    id: raw.id,
    reason: raw.reason,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase.rpc("decline_admission_offer", {
    p_offer_id: data.id,
    p_reason: data.reason,
  });
  if (error) mapWriteError(error);
  return (Array.isArray(row) ? row[0] : row) as AdmissionOffer;
}

export async function withdrawOffer(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsOfferManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionOfferReasonSchema, {
    id: raw.id,
    reason: raw.reason,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase.rpc("withdraw_admission_offer", {
    p_offer_id: data.id,
    p_reason: data.reason,
  });
  if (error) mapWriteError(error);
  return (Array.isArray(row) ? row[0] : row) as AdmissionOffer;
}

export async function reissueOffer(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsOfferManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionOfferReissueSchema, {
    id: raw.id,
    validUntil: raw.validUntil,
    conditionsText: raw.conditionsText,
    instructionsText: raw.instructionsText,
    reason: raw.reason,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase.rpc("reissue_admission_offer", {
    p_offer_id: data.id,
    p_valid_until: toIsoValidUntil(data.validUntil),
    p_conditions_text: data.conditionsText ?? null,
    p_instructions_text: data.instructionsText ?? null,
    p_reason: data.reason,
  });
  if (error) mapWriteError(error);
  return (Array.isArray(row) ? row[0] : row) as AdmissionOffer;
}

export async function getAdmissionConfirmationReadiness(
  applicationId: string,
): Promise<AdmissionConfirmationReadiness> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const [{ data: decision }, offers] = await Promise.all([
    supabase
      .from("admission_selection_decisions")
      .select("decision")
      .eq("application_id", applicationId)
      .eq("institution_id", institutionId)
      .maybeSingle(),
    listApplicationOffers(applicationId),
  ]);

  const selectionSelected =
    (decision?.decision as AdmissionSelectionDecisionStatus | undefined) === "SELECTED";
  const accepted = offers.find((offer) => offer.status === "ACCEPTED") ?? null;
  const active =
    offers.find((offer) => offer.status === "DRAFT" || offer.status === "ISSUED") ?? null;
  const hasActiveOrAcceptedOffer = !!accepted || !!active;
  const offerAccepted = !!accepted;
  const ready = selectionSelected && offerAccepted;

  let summary: string;
  if (!selectionSelected) {
    summary = "Selection decision must be SELECTED before confirmation.";
  } else if (offerAccepted) {
    summary = `Offer ${accepted!.offer_number} accepted. Ready for confirmation.`;
  } else if (active) {
    summary = `Offer ${active.offer_number} is ${active.status.toLowerCase()}; acceptance required.`;
  } else {
    summary = "No offer has been created for this selected application.";
  }

  return {
    selectionSelected,
    hasActiveOrAcceptedOffer,
    offerAccepted,
    ready,
    summary,
    offerId: accepted?.id ?? active?.id ?? null,
    offerNumber: accepted?.offer_number ?? active?.offer_number ?? null,
  };
}

export async function getApplicationOfferPanel(
  applicationId: string,
): Promise<AdmissionApplicationOfferPanel> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const [offers, { data: decision }] = await Promise.all([
    listApplicationOffers(applicationId),
    supabase
      .from("admission_selection_decisions")
      .select("decision")
      .eq("application_id", applicationId)
      .eq("institution_id", institutionId)
      .maybeSingle(),
  ]);

  const selectionDecision =
    (decision?.decision as AdmissionSelectionDecisionStatus | undefined) ?? null;
  const selectionSelected = selectionDecision === "SELECTED";
  const accepted = offers.find((offer) => offer.status === "ACCEPTED") ?? null;
  const active =
    offers.find((offer) => offer.status === "DRAFT" || offer.status === "ISSUED") ?? null;
  const hasActiveOrAcceptedOffer = !!accepted || !!active;
  const offerAccepted = !!accepted;
  const ready = selectionSelected && offerAccepted;

  let summary: string;
  if (!selectionSelected) {
    summary = "Selection decision must be SELECTED before confirmation.";
  } else if (offerAccepted) {
    summary = `Offer ${accepted!.offer_number} accepted. Ready for confirmation.`;
  } else if (active) {
    summary = `Offer ${active.offer_number} is ${active.status.toLowerCase()}; acceptance required.`;
  } else {
    summary = "No offer has been created for this selected application.";
  }

  return {
    offers,
    confirmation: {
      selectionSelected,
      hasActiveOrAcceptedOffer,
      offerAccepted,
      ready,
      summary,
      offerId: accepted?.id ?? active?.id ?? null,
      offerNumber: accepted?.offer_number ?? active?.offer_number ?? null,
    },
    selectionDecision,
  };
}
