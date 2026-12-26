import "server-only";

import { cache } from "react";
import {
  APPLICATION_SEARCH_APPLICANT_BATCH,
  APPLICATION_SEARCH_ID_CHUNK,
  APPLICATION_SEARCH_IN_OR_LIMIT,
  buildApplicationSearchOrClause,
  chunkIds,
  mergeRowsById,
} from "@/lib/admissions/application-search";
import { collectBoundedPages, BoundedPageFetchError } from "@/lib/admissions/bounded-page-fetch";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { sanitizeSearchTerm } from "@/lib/search";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import {
  admissionApplicationCreateSchema,
  admissionApplicationDraftUpdateSchema,
  admissionApplicationIdSchema,
  admissionApplicationOwnerAssignSchema,
  admissionsApplicationsListQuerySchema,
  admissionsListOffset,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsApplicationsWriter,
  requireAdmissionsAssignLeads,
  requireAdmissionsUser,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  assertCanAccessAssignedApplication,
  resolveApplicationListOwnerFilter,
} from "@/server/services/admissions/application-access";
import { resolveActorCampusId } from "@/server/services/campuses/access";
import {
  assertSameInstitution,
  resolveInstitutionId,
} from "@/server/services/academic-masters/hierarchy";
import {
  hasReachedBusinessRound,
  type AdmissionBusinessRoundId,
} from "@/lib/admissions/business-journey";
import {
  loadBusinessJourneySnapshots,
  presentBusinessJourneyForList,
} from "@/server/services/admissions/business-journey-snapshots";
import {
  ADMISSION_APPLICATION_TRANSITIONS,
  admissionApplicationAuditSnapshot,
  type AdmissionApplication,
  type AdmissionApplicationDetail,
  type AdmissionApplicationListItem,
  type AdmissionApplicationStatus,
} from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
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

function mapRpcError(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  if (message.includes("ADMISSIONS_FORBIDDEN") || error?.code === "42501") {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Application was not found.");
  }
  if (message.includes("ADMISSIONS_CONFLICT") || error?.code === "23505") {
    throw new AppError(
      "CONFLICT",
      "An active application already exists for this programme offering.",
    );
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^.*ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions application mutation failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

function mapWriteError(error: { message?: string; code?: string } | null, duplicateMessage: string) {
  const message = error?.message ?? "";
  if (error?.code === "23505") {
    throw new AppError("CONFLICT", duplicateMessage);
  }
  if (message.includes("CAMPUS_MISMATCH") || message.includes("CAMPUS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You cannot choose another campus.");
  }
  if (message.includes("CAMPUS_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "CAMPUS_REQUIRED");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions application write failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

function clientCampusId(input: unknown): string | undefined {
  if (!input || typeof input !== "object") return undefined;
  const raw = input as Record<string, unknown>;
  const value = raw.campusId ?? raw.campus_id;
  if (value == null || value === "") return undefined;
  if (typeof value !== "string" || value.trim() === "") {
    throw new AppError("FORBIDDEN", "You cannot choose another campus.");
  }
  return value.trim();
}

function omitClientCampus(input: unknown): unknown {
  if (!input || typeof input !== "object") return input;
  const raw = { ...(input as Record<string, unknown>) };
  delete raw.campusId;
  delete raw.campus_id;
  return raw;
}

async function preferActorCampusId(): Promise<string | null> {
  try {
    return await resolveActorCampusId();
  } catch {
    return null;
  }
}

/** Campus for write paths when the actor has one; never accepts a client campus override. */
async function preferOperationalCampusForWrite(input: unknown): Promise<string | null> {
  const campusId = await preferActorCampusId();
  const supplied = clientCampusId(input);
  if (supplied && campusId && supplied !== campusId) {
    throw new AppError("FORBIDDEN", "You cannot choose another campus.");
  }
  if (supplied && !campusId) {
    throw new AppError("FORBIDDEN", "You cannot choose another campus.");
  }
  return campusId ?? supplied ?? null;
}

/** Optional campus label for Admissions UI (institution-wide reads do not require a selection). */
export const getOperationalCampus = cache(
  async (): Promise<{
    id: string;
    code: string;
    name: string;
  } | null> => {
    const campusId = await preferActorCampusId();
    if (!campusId) return null;
    const supabase = await createAuthenticatedServerClient();
    const { data, error } = await supabase
      .from("campuses")
      .select("id, code, name")
      .eq("id", campusId)
      .maybeSingle();
    if (error || !data) return null;
    const code = String(data.code ?? "");
    const name = String(data.name ?? "").trim() || code || "Campus";
    return { id: String(data.id), code, name };
  },
);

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
    entityType: "ADMISSION_APPLICATION",
    entityId,
    before,
    after,
  });
}

function assertTransition(
  current: AdmissionApplicationStatus,
  next: AdmissionApplicationStatus,
) {
  if (current === next) {
    throw new AppError("VALIDATION_ERROR", `Application is already ${next}.`);
  }
  if (!ADMISSION_APPLICATION_TRANSITIONS[current]?.includes(next)) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Application cannot move from ${current} to ${next}.`,
    );
  }
}

type OfferingJoin = {
  id: string;
  status: string;
  programme_id: string;
  admission_intake_id: string;
  programmes: { id: string; code: string; name: string } | { id: string; code: string; name: string }[] | null;
  admission_intakes:
    | {
        id: string;
        code: string;
        name: string;
        admission_cycle_id: string;
        admission_cycles:
          | { id: string; code: string; name: string }
          | { id: string; code: string; name: string }[]
          | null;
      }
    | {
        id: string;
        code: string;
        name: string;
        admission_cycle_id: string;
        admission_cycles:
          | { id: string; code: string; name: string }
          | { id: string; code: string; name: string }[]
          | null;
      }[]
    | null;
};

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function mapApplicationRow(row: Record<string, unknown>): AdmissionApplicationListItem {
  const applicant = one(
    row.admission_applicants as
      | {
          first_name: string;
          middle_name: string | null;
          last_name: string;
          email: string;
          mobile: string;
        }
      | {
          first_name: string;
          middle_name: string | null;
          last_name: string;
          email: string;
          mobile: string;
        }[]
      | null,
  );
  const offering = one(row.admission_program_offerings as OfferingJoin | OfferingJoin[] | null);
  const programme = one(offering?.programmes ?? null);
  const intake = one(offering?.admission_intakes ?? null);
  const cycle = one(intake?.admission_cycles ?? null);
  const university = one(
    row.admission_awarding_universities as
      | { code: string; name: string }
      | { code: string; name: string }[]
      | null,
  );
  const {
    admission_applicants: _a,
    admission_program_offerings: _o,
    admission_awarding_universities: _u,
    ...rest
  } = row;
  return {
    ...(rest as AdmissionApplication),
    applicant_first_name: applicant?.first_name ?? "",
    applicant_middle_name: applicant?.middle_name ?? null,
    applicant_last_name: applicant?.last_name ?? "",
    applicant_email: applicant?.email ?? "",
    applicant_mobile: applicant?.mobile ?? "",
    programme_code: programme?.code ?? "",
    programme_name: programme?.name ?? "",
    intake_code: intake?.code ?? "",
    intake_name: intake?.name ?? "",
    cycle_code: cycle?.code ?? "",
    cycle_name: cycle?.name ?? "",
    awarding_university_name: university?.name ?? null,
    awarding_university_code: university?.code ?? null,
  };
}

const APPLICATION_LIST_BATCH_SIZE = 500;
const APPLICATION_UNIVERSITY_UNSET = "NONE";

/**
 * Lightweight stub columns for collect-all / journey pre-filter paths.
 * Avoids nested join payloads until the visible page is hydrated.
 */
const APPLICATION_LIST_STUB_SELECT =
  "id, created_at, status, admission_program_offering_id, applicant_id, application_number, assigned_to_user_id";

/** List columns only — avoid `*` payload bloat on every Applications soft-nav. */
const APPLICATION_LIST_SELECT = `
  id,
  institution_id,
  applicant_id,
  admission_program_offering_id,
  awarding_university_id,
  campus_id,
  assigned_to_user_id,
  application_number,
  status,
  application_channel,
  started_at,
  submitted_at,
  created_at,
  updated_at,
  created_by,
  updated_by,
  admission_applicants!admission_applications_applicant_id_fkey (
    first_name, middle_name, last_name, email, mobile
  ),
  admission_awarding_universities (
    code, name
  ),
  admission_program_offerings!admission_applications_admission_program_offering_id_fkey (
    id, status, programme_id, admission_intake_id,
    programmes!admission_program_offerings_programme_id_fkey ( id, code, name ),
    admission_intakes!admission_program_offerings_admission_intake_id_fkey (
      id, code, name, admission_cycle_id,
      admission_cycles!admission_intakes_admission_cycle_id_fkey ( id, code, name )
    )
  )
`;

export async function listApplications(
  input: unknown,
  drillDown?: {
    applicationIds: string[];
    suppressProgramme?: boolean;
    suppressCycle?: boolean;
    suppressStatus?: boolean;
  } | null,
) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const query = parseOrThrow(admissionsApplicationsListQuerySchema, input);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const ownerScope = resolveApplicationListOwnerFilter(ctx);
  const from = admissionsListOffset(query);
  if (drillDown && drillDown.applicationIds.length === 0) {
    return { rows: [], total: 0, page: query.page, pageSize: query.pageSize };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
  function applyCommonFilters(request: any): any {
    let next = request;
    if (ownerScope.forcedOwnerId) {
      next = next.eq("assigned_to_user_id", ownerScope.forcedOwnerId);
    } else if (ownerScope.hideUnassigned) {
      next = next.not("assigned_to_user_id", "is", null);
    }
    if (drillDown && drillDown.applicationIds.length > 0) {
      next = next.in("id", [...new Set(drillDown.applicationIds)]);
    }
    if (query.status !== "ALL" && !drillDown?.suppressStatus) {
      next = next.eq("status", query.status);
    }
    if (query.cycleId && !drillDown?.suppressCycle) {
      next = next.eq(
        "admission_program_offerings.admission_intakes.admission_cycle_id",
        query.cycleId,
      );
    }
    if (query.intakeId) {
      next = next.eq(
        "admission_program_offerings.admission_intake_id",
        query.intakeId,
      );
    }
    if (query.programmeId && !drillDown?.suppressProgramme) {
      next = next.eq("admission_program_offerings.programme_id", query.programmeId);
    }
    if (query.offeringId) {
      next = next.eq("admission_program_offering_id", query.offeringId);
    }
    if (query.awardingUniversityId === APPLICATION_UNIVERSITY_UNSET) {
      next = next.is("awarding_university_id", null);
    } else if (query.awardingUniversityId) {
      next = next.eq("awarding_university_id", query.awardingUniversityId);
    }
    if (query.submittedFrom) next = next.gte("submitted_at", query.submittedFrom);
    if (query.submittedTo) next = next.lte("submitted_at", query.submittedTo);
    return next;
  }

  const searchTerm = query.search ? sanitizeSearchTerm(query.search) : "";

  type ApplicationStub = {
    id: string;
    created_at?: string | null;
    status: AdmissionApplicationStatus;
    admission_program_offering_id: string;
    applicant_id?: string | null;
    application_number?: string | null;
  };

  async function resolveSearchApplicantIds(): Promise<string[]> {
    const applicantOr = postgrestIlikeOr(
      ["first_name", "middle_name", "last_name", "email", "mobile"],
      searchTerm,
    );
    if (!applicantOr) return [];
    try {
      // Skip a separate exact-count round-trip; page until short.
      const matches = await collectBoundedPages(
        async (rangeFrom, rangeTo) => {
          const { data: pageRows, error } = await supabase
            .from("admission_applicants")
            .select("id")
            .eq("institution_id", institutionId)
            .or(applicantOr)
            .order("id", { ascending: true })
            .range(rangeFrom, rangeTo);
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
          return { rows: (pageRows ?? []) as Array<{ id: string }> };
        },
        { pageSize: APPLICATION_SEARCH_APPLICANT_BATCH },
      );
      return matches.map((row) => row.id);
    } catch (error) {
      if (error instanceof BoundedPageFetchError) {
        logger.error("Admissions applicant search fetch failed", {
          message: error.message,
          code: error.causeError?.code ?? error.code,
        });
        throw new AppError("INTERNAL_ERROR");
      }
      throw error;
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
  async function fetchBoundedApplicationStubs(applyExtra: (request: any) => any) {
    const countQuery = applyExtra(
      applyCommonFilters(
        supabase
          .from("admission_applications")
          .select("id", { count: "exact", head: true })
          .eq("institution_id", institutionId),
      ),
    );
    const { count, error: countError } = await countQuery;
    if (countError) {
      logger.error("Admissions application count failed", { code: countError.code ?? "UNKNOWN" });
      throw new AppError("INTERNAL_ERROR");
    }
    try {
      return (await collectBoundedPages(
        async (rangeFrom, rangeTo) => {
          const { data: pageRows, error } = await applyExtra(
            applyCommonFilters(
              supabase
                .from("admission_applications")
                .select(APPLICATION_LIST_STUB_SELECT)
                .eq("institution_id", institutionId)
                .order("created_at", { ascending: false })
                .order("id", { ascending: false }),
            ),
          ).range(rangeFrom, rangeTo);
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
          return { rows: (pageRows ?? []) as ApplicationStub[] };
        },
        {
          pageSize: APPLICATION_LIST_BATCH_SIZE,
          expectedTotal: typeof count === "number" ? count : null,
        },
      )) as ApplicationStub[];
    } catch (error) {
      if (error instanceof BoundedPageFetchError) {
        logger.error("Admissions application fetch failed", {
          message: error.message,
          code: error.causeError?.code ?? error.code,
        });
        throw new AppError("INTERNAL_ERROR");
      }
      throw error;
    }
  }

  async function fetchSearchStubs(
    applicantIds?: string[],
    applicationNumberFilter?: string | null,
  ): Promise<ApplicationStub[]> {
    const numberFilter =
      applicationNumberFilter === undefined
        ? postgrestIlikeOr(["application_number"], searchTerm)
        : applicationNumberFilter;
    const resolvedApplicantIds = applicantIds ?? (await resolveSearchApplicantIds());
    const byNumber = numberFilter
      ? await fetchBoundedApplicationStubs((request) => request.or(numberFilter))
      : [];
    const byApplicant: ApplicationStub[] = [];
    for (const ids of chunkIds(resolvedApplicantIds, APPLICATION_SEARCH_ID_CHUNK)) {
      byApplicant.push(
        ...(await fetchBoundedApplicationStubs((request) => request.in("applicant_id", ids))),
      );
    }
    return mergeRowsById([...byNumber, ...byApplicant]) as ApplicationStub[];
  }

  async function hydrateApplicationsByIds(ids: string[]): Promise<AdmissionApplicationListItem[]> {
    if (ids.length === 0) return [];
    const hydrated: AdmissionApplicationListItem[] = [];
    for (const idsChunk of chunkIds(ids, APPLICATION_SEARCH_ID_CHUNK)) {
      const { data, error } = await supabase
        .from("admission_applications")
        .select(APPLICATION_LIST_SELECT)
        .eq("institution_id", institutionId)
        .in("id", idsChunk);
      if (error) {
        logger.error("Admissions application hydrate failed", { code: error.code ?? "UNKNOWN" });
        throw new AppError("INTERNAL_ERROR");
      }
      hydrated.push(
        ...((data ?? []) as Record<string, unknown>[]).map((row) => mapApplicationRow(row)),
      );
    }
    const byId = new Map(hydrated.map((row) => [row.id, row]));
    return ids
      .map((id) => byId.get(id))
      .filter((row): row is AdmissionApplicationListItem => Boolean(row));
  }

  function withDeferredJourney(
    rows: AdmissionApplicationListItem[],
  ): AdmissionApplicationListItem[] {
    return rows.map((row) => ({
      ...row,
      business_round_label: row.business_round_label ?? "—",
      business_round_id: row.business_round_id ?? null,
      business_next_action: row.business_next_action ?? "Open application",
      business_round_status: row.business_round_status ?? "—",
    }));
  }

  /**
   * Fast search path: resolve applicant ids, then one institution-scoped
   * PostgREST `or` + `range` (+ separate lightweight count). Falls back to
   * stub collect + page hydrate when the applicant-id IN clause would be too large.
   */
  async function fetchSearchPage(): Promise<{
    rows: AdmissionApplicationListItem[];
    total: number;
  }> {
    const applicationNumberFilter = postgrestIlikeOr(["application_number"], searchTerm);
    const applicantIds = await resolveSearchApplicantIds();
    if (!applicationNumberFilter && applicantIds.length === 0) {
      return { rows: [], total: 0 };
    }

    if (applicantIds.length <= APPLICATION_SEARCH_IN_OR_LIMIT) {
      const orClause = buildApplicationSearchOrClause(applicationNumberFilter, applicantIds);
      if (!orClause) return { rows: [], total: 0 };

      const countQuery = applyCommonFilters(
        supabase
          .from("admission_applications")
          .select("id", { count: "exact", head: true })
          .eq("institution_id", institutionId)
          .or(orClause),
      );
      const dataQuery = applyCommonFilters(
        supabase
          .from("admission_applications")
          .select(APPLICATION_LIST_SELECT)
          .eq("institution_id", institutionId)
          .or(orClause)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, from + query.pageSize - 1),
      );
      const [{ count, error: countError }, { data, error }] = await Promise.all([
        countQuery,
        dataQuery,
      ]);
      if (countError || error) {
        logger.error("Admissions application search page failed", {
          code: (countError ?? error)?.code ?? "UNKNOWN",
        });
        throw new AppError("INTERNAL_ERROR");
      }
      const mapped = ((data ?? []) as Record<string, unknown>[]).map((row) =>
        mapApplicationRow(row),
      );
      return { rows: withDeferredJourney(mapped), total: count ?? 0 };
    }

    const stubs = await fetchSearchStubs(applicantIds, applicationNumberFilter);
    const pageIds = stubs.slice(from, from + query.pageSize).map((row) => row.id);
    const mapped = await hydrateApplicationsByIds(pageIds);
    return { rows: withDeferredJourney(mapped), total: stubs.length };
  }

  const needsJourneyEnrich =
    query.businessRound !== "ALL" ||
    query.reachedRound !== "ALL" ||
    query.roundStatus !== "ALL";

  // When filtering by college-facing journey fields, enrich then paginate so
  // Dashboard funnel/queue drill-downs match Applications totals.
  if (needsJourneyEnrich) {
    const stubs = query.search
      ? await fetchSearchStubs()
      : await fetchBoundedApplicationStubs((request) => request);
    const snapshots = await loadBusinessJourneySnapshots({
      institutionId,
      applications: stubs.map((row) => ({
        id: row.id,
        status: row.status,
        offeringId: row.admission_program_offering_id,
      })),
    });
    const enrichedStubs = stubs
      .map((row) => {
        const snap = snapshots.get(row.id);
        const presentation = snap
          ? presentBusinessJourneyForList(snap)
          : {
              currentStage: "—",
              nextAction: "Open application",
              roundId: null,
              roundStatus: "—",
            };
        return {
          id: row.id,
          business_round_label: presentation.currentStage,
          business_round_id: presentation.roundId,
          business_next_action: presentation.nextAction,
          business_round_status: presentation.roundStatus,
          _snapshot: snap ?? null,
        };
      })
      .filter((row) => {
        if (query.businessRound !== "ALL" && row.business_round_id !== query.businessRound) {
          return false;
        }
        if (query.roundStatus !== "ALL" && row.business_round_status !== query.roundStatus) {
          return false;
        }
        if (query.reachedRound !== "ALL") {
          if (
            !row._snapshot ||
            !hasReachedBusinessRound(
              row._snapshot,
              query.reachedRound as AdmissionBusinessRoundId,
            )
          ) {
            return false;
          }
        }
        return true;
      });

    const total = enrichedStubs.length;
    const pageStubs = enrichedStubs.slice(from, from + query.pageSize);
    const mapped = await hydrateApplicationsByIds(pageStubs.map((row) => row.id));
    const presentationById = new Map(
      pageStubs.map((row) => [
        row.id,
        {
          business_round_label: row.business_round_label,
          business_round_id: row.business_round_id,
          business_next_action: row.business_next_action,
          business_round_status: row.business_round_status,
        },
      ]),
    );
    const rows = mapped.map((row) => ({
      ...row,
      ...(presentationById.get(row.id) ?? {
        business_round_label: "—",
        business_round_id: null,
        business_next_action: "Open application",
        business_round_status: "—",
      }),
    }));
    return { rows, total, page: query.page, pageSize: query.pageSize };
  }

  if (query.search) {
    const page = await fetchSearchPage();
    return { rows: page.rows, total: page.total, page: query.page, pageSize: query.pageSize };
  }

  // Default path: one page query. Exact COUNT blocked every navigation.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
  const dataRequest: any = applyCommonFilters(
    supabase
      .from("admission_applications")
      .select(APPLICATION_LIST_SELECT)
      .eq("institution_id", institutionId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + query.pageSize - 1),
  );

  const { data, error } = await dataRequest;
  if (error) {
    logger.error("Admissions application list failed", {
      code: error.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const mapped = ((data ?? []) as Record<string, unknown>[]).map((row) =>
    mapApplicationRow(row),
  );
  const hasMore = mapped.length >= query.pageSize;

  // Deferred enrichment: default list path returns the page immediately.
  // Journey satellite fan-out (~15 PostgREST reads) runs via enrichApplicationsJourneyAction.
  return {
    rows: withDeferredJourney(mapped),
    total: from + mapped.length + (hasMore ? 1 : 0),
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function getApplication(applicationId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      applicationId,
    )
  ) {
    throw new AppError("VALIDATION_ERROR", "Select a valid application.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_applications")
    .select(`
      *,
      admission_applicants!admission_applications_applicant_id_fkey!inner (
        first_name, middle_name, last_name, email, mobile,
        alternate_mobile, date_of_birth, status
      ),
      admission_awarding_universities (
        code, name
      ),
      admission_program_offerings!admission_applications_admission_program_offering_id_fkey!inner (
        id, status, programme_id, admission_intake_id,
        programmes!admission_program_offerings_programme_id_fkey!inner ( id, code, name ),
        admission_intakes!admission_program_offerings_admission_intake_id_fkey!inner (
          id, code, name, admission_cycle_id,
          admission_cycles!admission_intakes_admission_cycle_id_fkey!inner ( id, code, name )
        )
      )
    `)
    .eq("id", applicationId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!data) {
    throw new AppError("NOT_FOUND", "Application was not found.");
  }
  assertCanAccessAssignedApplication(
    ctx,
    (data as { assigned_to_user_id?: string | null }).assigned_to_user_id ?? null,
  );

  const base = mapApplicationRow(data as Record<string, unknown>);
  const applicant = one(
    (data as Record<string, unknown>).admission_applicants as
      | {
          alternate_mobile: string | null;
          date_of_birth: string | null;
          status: string;
        }
      | {
          alternate_mobile: string | null;
          date_of_birth: string | null;
          status: string;
        }[]
      | null,
  );
  const offering = one(
    (data as Record<string, unknown>).admission_program_offerings as OfferingJoin | OfferingJoin[] | null,
  );
  const intake = one(offering?.admission_intakes ?? null);
  const cycle = one(intake?.admission_cycles ?? null);
  const programme = one(offering?.programmes ?? null);

  let applicationFeePayment: AdmissionApplicationDetail["application_fee_payment"] = null;
  try {
    const { data: paidEvent } = await supabase
      .from("admission_domain_events")
      .select("payload, created_at")
      .eq("institution_id", ctx.session.user.institution_id)
      .eq("aggregate_id", applicationId)
      .eq("event_type", "APPLICATION_FEE_PAID")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (paidEvent && paidEvent.payload && typeof paidEvent.payload === "object") {
      const p = paidEvent.payload as Record<string, unknown>;
      applicationFeePayment = {
        status: "PAID",
        gateway: typeof p.gateway === "string" ? p.gateway : null,
        gateway_status_code:
          typeof p.gateway_status_code === "string" ? p.gateway_status_code : null,
        amount_paid: typeof p.amount_paid === "string" ? p.amount_paid : null,
        currency: typeof p.currency === "string" && p.currency ? p.currency : "INR",
        payment_reference:
          typeof p.payment_reference === "string" ? p.payment_reference : null,
        bank_ref_no: typeof p.bank_ref_no === "string" ? p.bank_ref_no : null,
        application_ref: typeof p.application_ref === "string" ? p.application_ref : null,
        paid_at: typeof paidEvent.created_at === "string" ? paidEvent.created_at : null,
      };
    } else {
      const { data: receiptRow } = await supabase
        .from("admission_application_intake_receipts")
        .select("payload, created_at")
        .eq("institution_id", ctx.session.user.institution_id)
        .eq("application_id", applicationId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const raw = (receiptRow?.payload ?? null) as Record<string, unknown> | null;
      const pm =
        raw && raw._payment && typeof raw._payment === "object"
          ? (raw._payment as Record<string, unknown>)
          : null;
      if (pm && pm.verified === true && pm.status === "PAID") {
        applicationFeePayment = {
          status: "PAID",
          gateway: typeof pm.gateway === "string" ? pm.gateway : null,
          gateway_status_code:
            typeof pm.gateway_status_code === "string" ? pm.gateway_status_code : null,
          amount_paid: typeof pm.amount_paid === "string" ? pm.amount_paid : null,
          currency: typeof pm.currency === "string" && pm.currency ? pm.currency : "INR",
          payment_reference:
            typeof pm.payment_reference === "string" ? pm.payment_reference : null,
          bank_ref_no: typeof pm.bank_ref_no === "string" ? pm.bank_ref_no : null,
          application_ref: typeof pm.application_ref === "string" ? pm.application_ref : null,
          paid_at:
            typeof receiptRow?.created_at === "string" ? receiptRow.created_at : null,
        };
      }
    }
  } catch {
    // best-effort: never block application detail if payment event lookup fails
  }

  const detail: AdmissionApplicationDetail = {
    ...base,
    applicant_date_of_birth: applicant?.date_of_birth ?? null,
    applicant_alternate_mobile: applicant?.alternate_mobile ?? null,
    applicant_status: (applicant?.status as AdmissionApplicationDetail["applicant_status"]) ?? "ACTIVE",
    offering_status: offering?.status ?? "",
    intake_id: intake?.id ?? "",
    cycle_id: cycle?.id ?? "",
    programme_id: programme?.id ?? "",
    application_fee_payment: applicationFeePayment,
  };
  return detail;
}

export async function listApplicationsForApplicant(applicantId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const ownerScope = resolveApplicationListOwnerFilter(ctx);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder
  let request: any = supabase
    .from("admission_applications")
    .select(APPLICATION_LIST_SELECT)
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("applicant_id", applicantId);
  if (ownerScope.forcedOwnerId) {
    request = request.eq("assigned_to_user_id", ownerScope.forcedOwnerId);
  } else if (ownerScope.hideUnassigned) {
    request = request.not("assigned_to_user_id", "is", null);
  }
  const { data, error } = await request.order("created_at", { ascending: false });
  if (error) throw new AppError("INTERNAL_ERROR");
  return ((data ?? []) as Record<string, unknown>[]).map((row) => mapApplicationRow(row));
}

async function assertOfferingUsable(
  institutionId: string,
  offeringId: string,
) {
  const supabase = await createAuthenticatedServerClient();
  const { data: offering, error } = await supabase
    .from("admission_program_offerings")
    .select("id, institution_id, status, admission_intake_id")
    .eq("id", offeringId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  assertSameInstitution(institutionId, offering, "Programme offering");
  if (offering!.status !== "OPEN") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Applications can only be created against OPEN programme offerings.",
    );
  }

  const { data: intake, error: intakeError } = await supabase
    .from("admission_intakes")
    .select("id, institution_id, status, admission_cycle_id")
    .eq("id", offering!.admission_intake_id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (intakeError) throw new AppError("INTERNAL_ERROR");
  assertSameInstitution(institutionId, intake, "Admission intake");
  if (intake!.status === "ARCHIVED" || intake!.status === "CLOSED") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Applications cannot be created for closed or archived intakes.",
    );
  }

  const { data: cycle, error: cycleError } = await supabase
    .from("admission_cycles")
    .select("id, institution_id, status")
    .eq("id", intake!.admission_cycle_id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (cycleError) throw new AppError("INTERNAL_ERROR");
  assertSameInstitution(institutionId, cycle, "Admission cycle");
  if (cycle!.status === "ARCHIVED" || cycle!.status === "CLOSED") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Applications cannot be created for closed or archived cycles.",
    );
  }

  return offering!;
}

export async function createApplication(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  // Intake is institution-wide: do not stamp the staff actor's operating campus.
  // Destination campus is resolved at confirmation from university academic mapping.
  await preferOperationalCampusForWrite(input); // rejects client campus overrides only
  const campusId = null;
  const data = parseOrThrow(admissionApplicationCreateSchema, omitClientCampus(input));
  const supabase = await createAuthenticatedServerClient();

  const { data: applicant, error: applicantError } = await supabase
    .from("admission_applicants")
    .select("id, institution_id, status")
    .eq("id", data.applicantId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (applicantError) throw new AppError("INTERNAL_ERROR");
  assertSameInstitution(institutionId, applicant, "Applicant");
  if (applicant!.status !== "ACTIVE") {
    throw new AppError("VALIDATION_ERROR", "Archived applicants cannot receive new applications.");
  }

  await assertOfferingUsable(institutionId, data.admissionProgramOfferingId);

  const { data: existing } = await supabase
    .from("admission_applications")
    .select("id, status")
    .eq("institution_id", institutionId)
    .eq("applicant_id", data.applicantId)
    .eq("admission_program_offering_id", data.admissionProgramOfferingId)
    .in("status", ["DRAFT", "SUBMITTED"])
    .maybeSingle();
  if (existing) {
    throw new AppError(
      "CONFLICT",
      "An active application already exists for this programme offering.",
    );
  }

  const { data: row, error } = await supabase.rpc("create_admission_application", {
    p_applicant_id: data.applicantId,
    p_admission_program_offering_id: data.admissionProgramOfferingId,
    p_awarding_university_id: data.awardingUniversityId ?? null,
    p_campus_id: campusId,
  });
  if (error) mapRpcError(error);
  const created = row as AdmissionApplication;
  if (!created?.id) {
    throw new AppError("INTERNAL_ERROR");
  }
  // Staff CRM create is an intake channel (does not overwrite lead acquisition source).
  // Campus is stamped from the actor when available. A client campus id is never written.
  let createdWithCampus = { ...created, campus_id: campusId ?? created.campus_id ?? null };
  if (campusId) {
    const { data: stamped, error: stampError } = await supabase
      .from("admission_applications")
      .update({
        campus_id: campusId,
        application_channel: "STAFF_ASSISTED",
        started_at: new Date().toISOString(),
        updated_by: ctx.session.user.id,
      })
      .eq("id", created.id)
      .eq("institution_id", institutionId)
      .is("application_channel", null)
      .select("id, campus_id")
      .maybeSingle();
    if (stampError) {
      mapWriteError(stampError, "An active application already exists for this programme offering.");
    }
    if (stamped?.campus_id) {
      createdWithCampus = { ...createdWithCampus, campus_id: stamped.campus_id as string };
    }
  }
  await audit(
    ctx.session,
    "APPLICATION_CREATED",
    created.id,
    null,
    {
      ...admissionApplicationAuditSnapshot(createdWithCampus as AdmissionApplication),
      campus_id: campusId,
      module: "ADMISSIONS",
    },
  );
  return createdWithCampus;
}

export async function updateDraftApplication(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const campusId = await preferOperationalCampusForWrite(input);
  const data = parseOrThrow(admissionApplicationDraftUpdateSchema, omitClientCampus(input));
  const supabase = await createAuthenticatedServerClient();

  const { data: before, error: beforeError } = await supabase
    .from("admission_applications")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) {
    throw new AppError("NOT_FOUND", "Application was not found.");
  }
  if (before.status !== "DRAFT") {
    throw new AppError("VALIDATION_ERROR", "Only draft applications can be edited.");
  }

  await assertOfferingUsable(institutionId, data.admissionProgramOfferingId);

  if (data.admissionProgramOfferingId !== before.admission_program_offering_id) {
    const { data: existing } = await supabase
      .from("admission_applications")
      .select("id")
      .eq("institution_id", institutionId)
      .eq("applicant_id", before.applicant_id)
      .eq("admission_program_offering_id", data.admissionProgramOfferingId)
      .in("status", ["DRAFT", "SUBMITTED"])
      .neq("id", data.id)
      .maybeSingle();
    if (existing) {
      throw new AppError(
        "CONFLICT",
        "An active application already exists for this programme offering.",
      );
    }
  }

  let nextUniversityId =
    data.awardingUniversityId ?? (before.awarding_university_id as string | null);
  if (data.admissionProgramOfferingId !== before.admission_program_offering_id) {
    // Offering change invalidates prior university unless re-validated for the new offering.
    nextUniversityId = data.awardingUniversityId ?? null;
  }
  if (nextUniversityId) {
    const { data: mapping } = await supabase
      .from("admission_program_offering_universities")
      .select("id, status, awarding_university_id")
      .eq("institution_id", institutionId)
      .eq("admission_program_offering_id", data.admissionProgramOfferingId)
      .eq("awarding_university_id", nextUniversityId)
      .eq("status", "ACTIVE")
      .maybeSingle();
    const { data: university } = mapping
      ? await supabase
          .from("admission_awarding_universities")
          .select("id, status")
          .eq("institution_id", institutionId)
          .eq("id", nextUniversityId)
          .eq("status", "ACTIVE")
          .maybeSingle()
      : { data: null };
    if (!mapping || !university) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Awarding university is not allowed for this programme offering.",
      );
    }
  } else if (nextUniversityId == null) {
    const { count } = await supabase
      .from("admission_program_offering_universities")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("admission_program_offering_id", data.admissionProgramOfferingId)
      .eq("status", "ACTIVE");
    if ((count ?? 0) === 1) {
      const { data: only } = await supabase
        .from("admission_program_offering_universities")
        .select("awarding_university_id")
        .eq("institution_id", institutionId)
        .eq("admission_program_offering_id", data.admissionProgramOfferingId)
        .eq("status", "ACTIVE")
        .maybeSingle();
      nextUniversityId = (only?.awarding_university_id as string | null) ?? null;
    }
  }

  const updatePayload: Record<string, unknown> = {
    admission_program_offering_id: data.admissionProgramOfferingId,
    awarding_university_id: nextUniversityId,
    updated_by: ctx.session.user.id,
  };
  if (campusId && before.campus_id == null) {
    updatePayload.campus_id = campusId;
  }

  const { data: row, error } = await supabase
    .from("admission_applications")
    .update(updatePayload)
    .eq("id", data.id)
    .eq("institution_id", institutionId)
    .select("*")
    .single();
  if (error) {
    mapWriteError(error, "An active application already exists for this programme offering.");
  }
  await audit(
    ctx.session,
    "APPLICATION_UPDATED",
    row!.id,
    admissionApplicationAuditSnapshot(before as AdmissionApplication),
    admissionApplicationAuditSnapshot(row as AdmissionApplication),
  );
  return row as AdmissionApplication;
}

export async function submitApplication(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const campusId = await preferActorCampusId();
  const data = parseOrThrow(admissionApplicationIdSchema, input);
  const supabase = await createAuthenticatedServerClient();

  const { data: before, error: beforeError } = await supabase
    .from("admission_applications")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) {
    throw new AppError("NOT_FOUND", "Application was not found.");
  }
  assertTransition(before.status as AdmissionApplicationStatus, "SUBMITTED");

  const { data: row, error } = await supabase.rpc("submit_admission_application", {
    p_application_id: data.id,
  });
  if (error) mapRpcError(error);
  const submitted = row as AdmissionApplication;
  const auditCampus =
    campusId ?? (before.campus_id as string | null | undefined) ?? null;
  await audit(
    ctx.session,
    "APPLICATION_SUBMITTED",
    data.id,
    {
      ...admissionApplicationAuditSnapshot(before as AdmissionApplication),
      campus_id: auditCampus,
    },
    {
      ...admissionApplicationAuditSnapshot(submitted),
      campus_id: auditCampus,
      module: "ADMISSIONS",
    },
  );
  void import("@/server/services/notifications/admissions-events").then(
    ({ flushNotificationsForAggregateBestEffort }) =>
      flushNotificationsForAggregateBestEffort(ctx.session.user.institution_id, submitted.id),
  );
  return submitted;
}

export async function cancelApplication(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const campusId = await preferActorCampusId();
  const data = parseOrThrow(admissionApplicationIdSchema, input);
  const supabase = await createAuthenticatedServerClient();

  const { data: before, error: beforeError } = await supabase
    .from("admission_applications")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) {
    throw new AppError("NOT_FOUND", "Application was not found.");
  }
  assertTransition(before.status as AdmissionApplicationStatus, "CANCELLED");

  const { data: row, error } = await supabase.rpc("cancel_admission_application", {
    p_application_id: data.id,
  });
  if (error) mapRpcError(error);
  const cancelled = row as AdmissionApplication;
  const auditCampus =
    campusId ?? (before.campus_id as string | null | undefined) ?? null;
  await audit(
    ctx.session,
    "APPLICATION_CANCELLED",
    data.id,
    {
      ...admissionApplicationAuditSnapshot(before as AdmissionApplication),
      campus_id: auditCampus,
    },
    {
      ...admissionApplicationAuditSnapshot(cancelled),
      campus_id: auditCampus,
      module: "ADMISSIONS",
    },
  );
  return cancelled;
}

export async function getApplicationStatusCounts() {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const ownerScope = resolveApplicationListOwnerFilter(ctx);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder
  function scoped(request: any) {
    let next = request.eq("institution_id", institutionId);
    if (ownerScope.forcedOwnerId) {
      next = next.eq("assigned_to_user_id", ownerScope.forcedOwnerId);
    } else if (ownerScope.hideUnassigned) {
      next = next.not("assigned_to_user_id", "is", null);
    }
    return next;
  }
  const [{ count: total }, { count: draft }, { count: submitted }] = await Promise.all([
    scoped(supabase.from("admission_applications").select("id", { count: "exact", head: true })),
    scoped(
      supabase.from("admission_applications").select("id", { count: "exact", head: true }),
    ).eq("status", "DRAFT"),
    scoped(
      supabase.from("admission_applications").select("id", { count: "exact", head: true }),
    ).eq("status", "SUBMITTED"),
  ]);
  return {
    total: total ?? 0,
    draft: draft ?? 0,
    submitted: submitted ?? 0,
  };
}

/**
 * Admin-only ownership assignment for unassigned website/direct applications.
 * Does not create duplicate leads or applicants. Aligns linked converted lead when present.
 */
export async function assignApplicationOwner(input: unknown): Promise<AdmissionApplication> {
  requireConfigured();
  const ctx = await requireAdmissionsAssignLeads();
  const data = parseOrThrow(admissionApplicationOwnerAssignSchema, input);
  const supabase = await createAuthenticatedServerClient();

  const { data: before } = await supabase
    .from("admission_applications")
    .select("id, assigned_to_user_id, application_number, scope_id")
    .eq("id", data.applicationId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();

  const { data: row, error } = await supabase.rpc("admissions_assign_application_owner", {
    p_application_id: data.applicationId,
    p_assignee_user_id: data.assigneeUserId,
    p_reason: data.reason,
  });
  if (error) mapRpcError(error);
  if (!row?.id) throw new AppError("INTERNAL_ERROR");

  const previousOwner =
    before && typeof before.assigned_to_user_id === "string" ? before.assigned_to_user_id : null;
  if (previousOwner !== data.assigneeUserId) {
    try {
      const {
        resolveAdmissionsPortfolioRecipientIds,
        resolveEligibleLeadOwnerRecipientId,
      } = await import("@/server/services/notifications/lead-operational-notifications");
      const { dispatchNotificationEvent } = await import(
        "@/server/services/notifications/service"
      );
      const institutionId = ctx.session.user.institution_id;
      const [portfolioIds, ownerId] = await Promise.all([
        resolveAdmissionsPortfolioRecipientIds(institutionId),
        resolveEligibleLeadOwnerRecipientId(institutionId, data.assigneeUserId),
      ]);
      const recipients = [...new Set([...portfolioIds, ...(ownerId ? [ownerId] : [])])].filter(
        (id) => id !== ctx.session.user.id,
      );
      if (recipients.length > 0) {
        const applicationNumber =
          (row as AdmissionApplication).application_number ||
          (before?.application_number ? String(before.application_number) : null);
        await dispatchNotificationEvent({
          institutionId,
          scopeId: before?.scope_id ? String(before.scope_id) : null,
          eventType: "LEAD_ASSIGNED",
          sourceEntityType: "ADMISSION_APPLICATION",
          sourceEntityId: data.applicationId,
          recipientUserIds: recipients,
          title: previousOwner ? "Application reassigned" : "Application assigned",
          bodyText: applicationNumber
            ? `Application ${applicationNumber} was ${previousOwner ? "reassigned" : "assigned"} to you.`
            : `An application was ${previousOwner ? "reassigned" : "assigned"} to you.`,
          ctaPath: `/admissions/applications/${data.applicationId}`,
          targetType: "ADMISSION_APPLICATION",
          targetId: data.applicationId,
          actorUserId: ctx.session.user.id,
          dedupeKey: `app-owner:${data.applicationId}:${data.assigneeUserId}:${Date.now()}`,
          priority: "HIGH",
        });
      }
    } catch {
      // Assignment must succeed even if notification dispatch fails.
    }
  }

  return row as AdmissionApplication;
}

export const listOpenOfferingsForApplications = cache(async () => {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_program_offerings")
    .select(`
      id, institution_id, admission_intake_id, programme_id, status,
      application_opens_at, application_closes_at, seat_capacity, waitlist_capacity,
      created_at, updated_at, created_by, updated_by,
      programmes!admission_program_offerings_programme_id_fkey!inner ( code, name ),
      admission_intakes!admission_program_offerings_admission_intake_id_fkey!inner (
        id, code, name, status, admission_cycle_id,
        admission_cycles!admission_intakes_admission_cycle_id_fkey!inner ( id, code, name, status )
      )
    `)
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("status", "OPEN")
    .order("updated_at", { ascending: false });
  if (error) throw new AppError("INTERNAL_ERROR");

  return (data ?? []).map((row) => {
    const programme = one(
      row.programmes as { code: string; name: string } | { code: string; name: string }[] | null,
    );
    const intake = one(
      row.admission_intakes as
        | {
            id: string;
            code: string;
            name: string;
            admission_cycle_id: string;
            admission_cycles:
              | { id: string; code: string; name: string }
              | { id: string; code: string; name: string }[]
              | null;
          }
        | {
            id: string;
            code: string;
            name: string;
            admission_cycle_id: string;
            admission_cycles:
              | { id: string; code: string; name: string }
              | { id: string; code: string; name: string }[]
              | null;
          }[]
        | null,
    );
    const cycle = one(intake?.admission_cycles ?? null);
    return {
      id: row.id as string,
      programme_code: programme?.code ?? "",
      programme_name: programme?.name ?? "",
      intake_id: intake?.id ?? "",
      intake_code: intake?.code ?? "",
      intake_name: intake?.name ?? "",
      cycle_id: cycle?.id ?? "",
      cycle_code: cycle?.code ?? "",
      cycle_name: cycle?.name ?? "",
      label: `${programme?.code ?? "?"} · ${programme?.name ?? "Programme"} · ${intake?.name ?? "Intake"} · ${cycle?.name ?? "Cycle"}`,
    };
  });
});
