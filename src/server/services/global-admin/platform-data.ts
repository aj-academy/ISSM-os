import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { academicDatasetCampusFilter } from "@/lib/super-admin/operational-campus";
import { postgrestIlikeOr } from "@/lib/super-admin/postgrest-search";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { loadSuperAdminCampusView } from "@/server/services/campuses/access";
import {
  journeyIdentityIdsMatchingSearch,
  loadPlacementJourneyStudentDisplays,
} from "@/server/services/placement/journey-student-display";

export type PlatformDataOverviewDto = {
  admissions: {
    leads: number;
    applications: number;
    confirmed: number;
    enrolled: number;
  };
  academics: {
    students: number;
    faculty: number;
    programmes: number;
    enrolments: number;
  };
  placements: {
    companies: number;
    drives: number;
    registrations: number;
    offers: number;
  };
};

export type PlatformDataListResult<T> = {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export const PLATFORM_DATA_DEFAULT_PAGE_SIZE = 25;

type SortSpec = { column: string; ascending: boolean };

function pageBounds(page: number, pageSize: number) {
  const safePage = Math.max(1, page);
  const safeSize = Math.min(Math.max(pageSize, 1), 100);
  const from = (safePage - 1) * safeSize;
  const to = from + safeSize - 1;
  return { safePage, safeSize, from, to };
}

/** Parse `sort` / `-sort` against an allow-list. Always pair with secondary `id` order. */
function parseListSort(
  raw: string | undefined,
  allowed: Record<string, string>,
  fallback: SortSpec,
): SortSpec {
  if (!raw?.trim()) return fallback;
  const desc = raw.startsWith("-");
  const key = desc ? raw.slice(1) : raw;
  const column = allowed[key];
  if (!column) return fallback;
  return { column, ascending: !desc };
}

function emptyList<T>(page: number, pageSize: number): PlatformDataListResult<T> {
  return { items: [], page, pageSize, total: 0, totalPages: 1 };
}

function leadDisplayName(row: {
  first_name?: string | null;
  middle_name?: string | null;
  last_name?: string | null;
}) {
  return [row.first_name, row.middle_name, row.last_name].filter(Boolean).join(" ").trim();
}

async function headCount(
  run: () => PromiseLike<{ count: number | null; error: { code?: string } | null }>,
  table: string,
): Promise<number> {
  const { count, error } = await run();
  if (error) {
    logger.error("Platform data count failed", { table, code: error.code });
    throw new AppError("INTERNAL_ERROR", "Platform data could not be loaded.");
  }
  return count ?? 0;
}

function applyIlikeOr<T extends { or: (filters: string) => T }>(
  query: T,
  columns: readonly string[],
  raw: string | undefined,
): T {
  const filters = postgrestIlikeOr(columns, raw);
  return filters ? query.or(filters) : query;
}

async function collectIds(
  load: (from: number, to: number) => Promise<{ ids: Array<string | null>; error: { code?: string } | null }>,
): Promise<string[]> {
  const ids: string[] = [];
  const size = 1000;
  for (let page = 0; page < 20; page += 1) {
    const from = page * size;
    const { ids: batch, error } = await load(from, from + size - 1);
    if (error) {
      logger.error("Platform data id page failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR", "Platform data could not be loaded.");
    }
    for (const id of batch) if (id) ids.push(id);
    if (batch.length < size) return ids;
  }
  throw new AppError("INTERNAL_ERROR", "Platform data could not be loaded.");
}

async function selectedCampusId() {
  const view = await loadSuperAdminCampusView();
  return view?.selected?.id ?? null;
}

async function companyNameByIds(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  companyIds: string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(companyIds.filter(Boolean))];
  const map = new Map<string, string>();
  if (!ids.length) return map;
  const { data, error } = await supabase
    .from("placement_companies")
    .select("id, company_name")
    .in("id", ids);
  if (error) {
    logger.error("Platform company name lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Placement data.");
  }
  for (const row of data ?? []) {
    if (row.id) map.set(row.id, row.company_name);
  }
  return map;
}

export async function getPlatformDataOverview(): Promise<PlatformDataOverviewDto> {
  await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const campusId = await selectedCampusId();

  const [
    leads,
    applications,
    confirmed,
    enrolled,
    students,
    faculty,
    programmes,
    enrolments,
    companies,
    drives,
    registrations,
    offers,
  ] = await Promise.all([
    headCount(
      () =>
        supabase
          .from("admission_leads")
          .select("id", { count: "exact", head: true })
          .is("deleted_at", null),
      "admission_leads",
    ),
    headCount(() => {
      let request = supabase.from("admission_applications").select("id", { count: "exact", head: true });
      if (campusId) request = request.eq("campus_id", campusId);
      return request;
    }, "admission_applications"),
    headCount(() => {
      let request = supabase
        .from("admission_confirmations")
        .select("id", { count: "exact", head: true })
        .eq("status", "CONFIRMED");
      if (campusId) request = request.eq("campus_id", campusId);
      return request;
    }, "admission_confirmations"),
    headCount(() => {
      let request = supabase
        .from("admission_student_handovers")
        .select(
          "id, student_academic_enrolments!inner(sections!inner(campus_id))",
          { count: "exact", head: true },
        )
        .eq("status", "COMPLETED");
      if (campusId) {
        request = request.eq("student_academic_enrolments.sections.campus_id", campusId);
      }
      return request;
    }, "admission_student_handovers"),
    headCount(() => {
      let request = supabase
        .from("student_profiles")
        .select("id", { count: "exact", head: true })
        .eq("status", "ACTIVE");
      if (campusId) request = request.eq("current_campus_id", campusId);
      return request;
    }, "student_profiles"),
    (async () => {
      if (!campusId) {
        return headCount(
          () =>
            supabase
              .from("faculty_profiles")
              .select("id", { count: "exact", head: true })
              .eq("status", "ACTIVE"),
          "faculty_profiles",
        );
      }
      const ids = await collectIds(async (from, to) => {
        const { data, error } = await supabase
          .from("user_campus_access")
          .select("user_id")
          .eq("campus_id", campusId)
          .eq("status", "ACTIVE")
          .order("user_id", { ascending: true })
          .range(from, to);
        return { ids: (data ?? []).map((row) => row.user_id), error };
      });
      if (ids.length === 0) return 0;
      let total = 0;
      for (let index = 0; index < ids.length; index += 100) {
        const chunk = ids.slice(index, index + 100);
        total += await headCount(
          () =>
            supabase
              .from("faculty_profiles")
              .select("id", { count: "exact", head: true })
              .eq("status", "ACTIVE")
              .in("user_id", chunk),
          "faculty_profiles",
        );
      }
      return total;
    })(),
    headCount(
      () =>
        supabase.from("programmes").select("id", { count: "exact", head: true }).eq("status", "ACTIVE"),
      "programmes",
    ),
    headCount(() => {
      let request = supabase
        .from("student_academic_enrolments")
        .select("id, sections!inner(campus_id)", { count: "exact", head: true })
        .eq("status", "ACTIVE");
      if (campusId) request = request.eq("sections.campus_id", campusId);
      return request;
    }, "student_academic_enrolments"),
    headCount(
      () => supabase.from("placement_companies").select("id", { count: "exact", head: true }),
      "placement_companies",
    ),
    headCount(
      () => supabase.from("placement_drives").select("id", { count: "exact", head: true }),
      "placement_drives",
    ),
    headCount(() => {
      let request = supabase.from("placement_registrations").select("id", { count: "exact", head: true });
      if (campusId) request = request.eq("campus_id", campusId);
      return request;
    }, "placement_registrations"),
    headCount(() => {
      let request = supabase.from("placement_offers").select("id", { count: "exact", head: true });
      if (campusId) request = request.eq("campus_id", campusId);
      return request;
    }, "placement_offers"),
  ]);

  return {
    admissions: { leads, applications, confirmed, enrolled },
    academics: { students, faculty, programmes, enrolments },
    placements: { companies, drives, registrations, offers },
  };
}

export async function listPlatformLeads(input: {
  q?: string;
  status?: string;
  source?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
}): Promise<PlatformDataListResult<Record<string, unknown>>> {
  await requireGlobalSuperAdmin();
  const { safePage, safeSize, from, to } = pageBounds(
    input.page ?? 1,
    input.pageSize ?? PLATFORM_DATA_DEFAULT_PAGE_SIZE,
  );
  const sort = parseListSort(
    input.sort,
    { created_at: "created_at", status: "status", name: "last_name" },
    { column: "created_at", ascending: false },
  );
  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("admission_leads")
    .select(
      "id, lead_number, first_name, middle_name, last_name, email, mobile, status, source, programme_id, assigned_to_user_id, created_at, primary_source_id, closing_source_id",
      { count: "exact" },
    )
    .is("deleted_at", null)
    .order(sort.column, { ascending: sort.ascending })
    .order("id", { ascending: true })
    .range(from, to);
  if (input.status && input.status !== "ALL") query = query.eq("status", input.status);
  if (input.source && input.source !== "ALL") query = query.eq("source", input.source);
  query = applyIlikeOr(query, ["lead_number", "first_name", "last_name", "email", "mobile"], input.q);
  const { data, error, count } = await query;
  if (error) {
    logger.error("Platform leads list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Admissions data.");
  }
  const total = count ?? 0;
  const items = (data ?? []).map((row) => ({
    id: row.id,
    lead_number: row.lead_number,
    display_name: leadDisplayName(row),
    email: row.email,
    mobile: row.mobile,
    status: row.status,
    source: row.source,
    programme_id: row.programme_id,
    assigned_to: row.assigned_to_user_id,
    created_at: row.created_at,
  }));
  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

export async function listPlatformApplications(input: {
  q?: string;
  status?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
}): Promise<PlatformDataListResult<Record<string, unknown>>> {
  await requireGlobalSuperAdmin();
  const { safePage, safeSize, from, to } = pageBounds(
    input.page ?? 1,
    input.pageSize ?? PLATFORM_DATA_DEFAULT_PAGE_SIZE,
  );
  const sort = parseListSort(
    input.sort,
    { created_at: "created_at", submitted_at: "submitted_at", status: "status" },
    { column: "created_at", ascending: false },
  );
  const supabase = await createAuthenticatedServerClient();
  const campusId = await selectedCampusId();
  const campusView = await loadSuperAdminCampusView();
  const campusName = campusView?.selected?.name ?? null;
  let query = supabase
    .from("admission_applications")
    .select(
      "id, application_number, status, application_channel, submitted_at, created_at, applicant_id, admission_program_offering_id, campus_id, admission_applicants!admission_applications_applicant_id_fkey(first_name, middle_name, last_name, email)",
      { count: "exact" },
    )
    .order(sort.column, { ascending: sort.ascending })
    .order("id", { ascending: true })
    .range(from, to);
  if (campusId) query = query.eq("campus_id", campusId);
  if (input.status && input.status !== "ALL") query = query.eq("status", input.status);
  query = applyIlikeOr(query, ["application_number", "status"], input.q);
  const { data, error, count } = await query;
  if (error) {
    logger.error("Platform applications list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Admissions data.");
  }
  const total = count ?? 0;
  const items = (data ?? []).map((row) => {
    const applicant = Array.isArray(row.admission_applicants)
      ? row.admission_applicants[0]
      : row.admission_applicants;
    return {
      id: row.id,
      application_number: row.application_number,
      applicant: applicant ? leadDisplayName(applicant) : null,
      email: applicant?.email ?? null,
      status: row.status,
      channel: row.application_channel,
      campus: campusName,
      submitted_at: row.submitted_at,
      created_at: row.created_at,
    };
  });
  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

export async function listPlatformConfirmations(input: {
  q?: string;
  status?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
}): Promise<PlatformDataListResult<Record<string, unknown>>> {
  await requireGlobalSuperAdmin();
  const { safePage, safeSize, from, to } = pageBounds(
    input.page ?? 1,
    input.pageSize ?? PLATFORM_DATA_DEFAULT_PAGE_SIZE,
  );
  const sort = parseListSort(
    input.sort,
    { confirmed_at: "confirmed_at", created_at: "created_at", status: "status" },
    { column: "confirmed_at", ascending: false },
  );
  const supabase = await createAuthenticatedServerClient();
  const campusId = await selectedCampusId();
  const campusView = await loadSuperAdminCampusView();
  const campusName = campusView?.selected?.name ?? null;
  let query = supabase
    .from("admission_confirmations")
    .select(
      "id, admission_number, status, confirmed_at, created_at, snapshot_applicant_name, snapshot_programme_name, snapshot_application_number",
      { count: "exact" },
    )
    .order(sort.column, { ascending: sort.ascending, nullsFirst: false })
    .order("id", { ascending: true })
    .range(from, to);
  if (campusId) query = query.eq("campus_id", campusId);
  if (input.status && input.status !== "ALL") query = query.eq("status", input.status);
  query = applyIlikeOr(query, [
    "admission_number",
    "snapshot_applicant_name",
    "snapshot_programme_name",
  ], input.q);
  const { data, error, count } = await query;
  if (error) {
    logger.error("Platform confirmations list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Admissions data.");
  }
  const total = count ?? 0;
  const items = (data ?? []).map((row) => ({
    id: row.id,
    admission_number: row.admission_number,
    student: row.snapshot_applicant_name,
    programme: row.snapshot_programme_name,
    application: row.snapshot_application_number,
    campus: campusName,
    status: row.status,
    confirmed_at: row.confirmed_at,
    created_at: row.created_at,
  }));
  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

export async function listPlatformAdmissionsStaff(input: {
  q?: string;
  page?: number;
  pageSize?: number;
}): Promise<PlatformDataListResult<Record<string, unknown>>> {
  await requireGlobalSuperAdmin();
  const { safePage, safeSize, from, to } = pageBounds(input.page ?? 1, input.pageSize ?? 20);
  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("admissions_staff_memberships")
    .select("id, user_id, role_code, status, created_at, users(full_name, email)", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(from, to);
  query = applyIlikeOr(query, ["role_code"], input.q);
  const { data, error, count } = await query;
  if (error) {
    logger.error("Platform admissions staff list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Admissions data.");
  }
  const total = count ?? 0;
  const items = (data ?? []).map((row) => {
    const user = Array.isArray(row.users) ? row.users[0] : row.users;
    return {
      id: row.id,
      role: row.role_code,
      status: row.status,
      full_name: user?.full_name ?? null,
      email: user?.email ?? null,
      created_at: row.created_at,
    };
  });
  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

export async function listPlatformLeadSources(input: {
  q?: string;
  page?: number;
  pageSize?: number;
}): Promise<PlatformDataListResult<Record<string, unknown>>> {
  await requireGlobalSuperAdmin();
  const { safePage, safeSize, from, to } = pageBounds(input.page ?? 1, input.pageSize ?? 20);
  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("admission_lead_sources")
    .select("id, code, name, is_active, created_at", { count: "exact" })
    .order("name", { ascending: true })
    .range(from, to);
  query = applyIlikeOr(query, ["code", "name"], input.q);
  const { data, error, count } = await query;
  if (error) {
    logger.error("Platform lead sources list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Admissions data.");
  }
  const total = count ?? 0;
  return {
    items: (data ?? []).map((row) => ({
      id: row.id,
      source: row.code,
      name: row.name,
      status: row.is_active ? "ACTIVE" : "INACTIVE",
      created_at: row.created_at,
    })),
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

export async function listPlatformStudents(input: {
  q?: string;
  status?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
}): Promise<PlatformDataListResult<Record<string, unknown>>> {
  await requireGlobalSuperAdmin();
  const { safePage, safeSize, from, to } = pageBounds(
    input.page ?? 1,
    input.pageSize ?? PLATFORM_DATA_DEFAULT_PAGE_SIZE,
  );
  const sort = parseListSort(
    input.sort,
    { created_at: "created_at", name: "full_name", status: "status" },
    { column: "created_at", ascending: false },
  );
  const supabase = await createAuthenticatedServerClient();
  const campusId = await selectedCampusId();
  const campusView = await loadSuperAdminCampusView();
  const campusName = campusView?.selected?.name ?? null;
  let query = supabase
    .from("student_profiles")
    .select("id, register_number, full_name, status, created_at, user_id", { count: "exact" })
    .order(sort.column, { ascending: sort.ascending })
    .order("id", { ascending: true })
    .range(from, to);
  if (campusId) query = query.eq("current_campus_id", campusId);
  if (input.status && input.status !== "ALL") query = query.eq("status", input.status);
  query = applyIlikeOr(query, ["full_name", "register_number"], input.q);
  const { data, error, count } = await query;
  if (error) {
    logger.error("Platform students list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Academics data.");
  }
  const total = count ?? 0;
  const items = (data ?? []).map((row) => ({
    id: row.id,
    full_name: row.full_name,
    register_number: row.register_number,
    campus: campusName,
    status: row.status,
    created_at: row.created_at,
  }));
  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

export async function listPlatformFaculty(input: {
  q?: string;
  status?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
}): Promise<PlatformDataListResult<Record<string, unknown>>> {
  await requireGlobalSuperAdmin();
  const { safePage, safeSize, from, to } = pageBounds(
    input.page ?? 1,
    input.pageSize ?? PLATFORM_DATA_DEFAULT_PAGE_SIZE,
  );
  const sort = parseListSort(
    input.sort,
    { created_at: "created_at", name: "full_name", status: "status" },
    { column: "created_at", ascending: false },
  );
  const supabase = await createAuthenticatedServerClient();
  const campusId = await selectedCampusId();
  const campusView = await loadSuperAdminCampusView();
  const campusName = campusView?.selected?.name ?? null;
  let query = supabase
    .from("faculty_profiles")
    .select(
      "id, employee_id, full_name, official_email, department, status, created_at, user_id",
      { count: "exact" },
    )
    .order(sort.column, { ascending: sort.ascending })
    .order("id", { ascending: true })
    .range(from, to);
  if (campusId) {
    const ids = await collectIds(async (from, to) => {
      const { data: grants, error: grantError } = await supabase
        .from("user_campus_access")
        .select("user_id")
        .eq("campus_id", campusId)
        .eq("status", "ACTIVE")
        .order("user_id", { ascending: true })
        .range(from, to);
      return { ids: (grants ?? []).map((row) => row.user_id), error: grantError };
    });
    if (ids.length === 0) return emptyList(safePage, safeSize);
    query = query.in("user_id", ids);
  }
  if (input.status && input.status !== "ALL") query = query.eq("status", input.status);
  query = applyIlikeOr(query, ["full_name", "employee_id", "official_email"], input.q);
  const { data, error, count } = await query;
  if (error) {
    logger.error("Platform faculty list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Academics data.");
  }
  const total = count ?? 0;
  const items = (data ?? []).map((row) => ({
    id: row.id,
    full_name: row.full_name,
    email: row.official_email,
    department: row.department ?? null,
    employee_id: row.employee_id,
    campus: campusName,
    status: row.status,
    created_at: row.created_at,
  }));
  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

export type PlatformAcademicStructureDto = {
  programmes: Record<string, unknown>[];
  academicYears: Record<string, unknown>[];
  batches: Record<string, unknown>[];
  semesters: Record<string, unknown>[];
  sections: Record<string, unknown>[];
  subjects: Record<string, unknown>[];
  specializations: Record<string, unknown>[];
  summary: Record<string, number>;
};

export async function getPlatformAcademicStructure(): Promise<PlatformAcademicStructureDto> {
  await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const campusId = await selectedCampusId();
  const batchCampus = academicDatasetCampusFilter("batches", campusId);
  const sectionCampus = academicDatasetCampusFilter("sections", campusId);
  let batchesQuery = supabase
    .from("batches")
    .select("id, code, name, status, programme_id")
    .order("name")
    .limit(200);
  let sectionsQuery = supabase
    .from("sections")
    .select("id, code, name, status, batch_id")
    .order("name")
    .limit(200);
  if (batchCampus) batchesQuery = batchesQuery.eq(batchCampus.column, batchCampus.value);
  if (sectionCampus) sectionsQuery = sectionsQuery.eq(sectionCampus.column, sectionCampus.value);
  const [programmes, years, batches, semesters, sections, subjects, specializations] =
    await Promise.all([
      supabase.from("programmes").select("id, code, name, status").order("code").limit(200),
      supabase.from("academic_years").select("id, code, name, status").order("code").limit(100),
      batchesQuery,
      supabase.from("semesters").select("id, name, status, programme_id, sequence_no").order("sequence_no").limit(200),
      sectionsQuery,
      supabase.from("subjects").select("id, code, name, status, programme_id").order("code").limit(200),
      supabase.from("specializations").select("id, code, name, status, programme_id").order("code").limit(200),
    ]);

  const programmesRows = programmes.data ?? [];
  const yearsRows = years.data ?? [];
  const batchesRows = batches.data ?? [];
  const semestersRows = semesters.data ?? [];
  const sectionsRows = sections.data ?? [];
  const subjectsRows = subjects.data ?? [];
  const specializationsRows = specializations.data ?? [];
  const structureError = [programmes, years, batches, semesters, sections, subjects, specializations].find(
    (result) => result.error,
  );
  if (structureError?.error) {
    logger.error("Platform academic structure failed", { code: structureError.error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Academics data.");
  }

  return {
    programmes: programmesRows,
    academicYears: yearsRows,
    batches: batchesRows,
    semesters: semestersRows,
    sections: sectionsRows,
    subjects: subjectsRows,
    specializations: specializationsRows,
    summary: {
      programmes: programmesRows.length,
      academicYears: yearsRows.length,
      batches: batchesRows.length,
      semesters: semestersRows.length,
      sections: sectionsRows.length,
      subjects: subjectsRows.length,
      specializations: specializationsRows.length,
    },
  };
}

export type PlatformAcademicPerformanceDto = {
  assessments: Record<string, unknown>[];
  publishedMarks: number;
  assessmentCount: number;
  attendanceSessions: number;
};

export async function getPlatformAcademicPerformance(): Promise<PlatformAcademicPerformanceDto> {
  await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const campusId = await selectedCampusId();
  const assessmentCampus = academicDatasetCampusFilter("assessments", campusId);
  const attendanceCampus = academicDatasetCampusFilter("attendance", campusId);
  let assessmentsQuery = supabase
    .from("academic_assessments")
    .select(
      "id, title, status, marks_status, results_published_at, created_at, subject_id, sections!inner(campus_id)",
    )
    .order("created_at", { ascending: false })
    .limit(100);
  if (assessmentCampus) {
    assessmentsQuery = assessmentsQuery.eq(assessmentCampus.column, assessmentCampus.value);
  }
  const [assessments, marksPublished, attendanceSessions] = await Promise.all([
    assessmentsQuery,
    headCount(() => {
      let request = supabase
        .from("academic_assessments")
        .select("id, sections!inner(campus_id)", { count: "exact", head: true })
        .not("results_published_at", "is", null);
      if (assessmentCampus) request = request.eq(assessmentCampus.column, assessmentCampus.value);
      return request;
    }, "academic_assessments"),
    headCount(() => {
      let request = supabase
        .from("academic_attendance_sessions")
        .select("id, sections!inner(campus_id)", { count: "exact", head: true });
      if (attendanceCampus) request = request.eq(attendanceCampus.column, attendanceCampus.value);
      return request;
    }, "academic_attendance_sessions"),
  ]);
  if (assessments.error) {
    logger.error("Platform assessments failed", { code: assessments.error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Academics data.");
  }
  return {
    assessments: assessments.data ?? [],
    publishedMarks: marksPublished,
    assessmentCount: assessments.data?.length ?? 0,
    attendanceSessions,
  };
}

export async function listPlatformCompanies(input: {
  q?: string;
  status?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
}): Promise<PlatformDataListResult<Record<string, unknown>>> {
  await requireGlobalSuperAdmin();
  const { safePage, safeSize, from, to } = pageBounds(
    input.page ?? 1,
    input.pageSize ?? PLATFORM_DATA_DEFAULT_PAGE_SIZE,
  );
  const sort = parseListSort(
    input.sort,
    { created_at: "created_at", name: "company_name", status: "status" },
    { column: "created_at", ascending: false },
  );
  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("placement_companies")
    .select("id, company_code, company_name, industry, status, created_at", { count: "exact" })
    .order(sort.column, { ascending: sort.ascending })
    .order("id", { ascending: true })
    .range(from, to);
  if (input.status && input.status !== "ALL") query = query.eq("status", input.status);
  query = applyIlikeOr(query, ["company_name", "company_code"], input.q);
  const { data, error, count } = await query;
  if (error) {
    logger.error("Platform companies list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Placement data.");
  }
  const total = count ?? 0;
  const items = (data ?? []).map((row) => ({
    id: row.id,
    name: row.company_name,
    company_code: row.company_code,
    industry: row.industry,
    status: row.status,
    created_at: row.created_at,
  }));
  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

export async function listPlatformDrives(input: {
  q?: string;
  status?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
}): Promise<PlatformDataListResult<Record<string, unknown>>> {
  await requireGlobalSuperAdmin();
  const { safePage, safeSize, from, to } = pageBounds(
    input.page ?? 1,
    input.pageSize ?? PLATFORM_DATA_DEFAULT_PAGE_SIZE,
  );
  const sort = parseListSort(
    input.sort,
    { created_at: "created_at", status: "status", title: "title" },
    { column: "created_at", ascending: false },
  );
  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("placement_drives")
    .select(
      "id, drive_code, title, job_role, status, registration_opens_at, registration_deadline, created_at, company_id, placement_companies!placement_drives_company_id_fkey(company_name)",
      { count: "exact" },
    )
    .order(sort.column, { ascending: sort.ascending })
    .order("id", { ascending: true })
    .range(from, to);
  if (input.status && input.status !== "ALL") query = query.eq("status", input.status);
  query = applyIlikeOr(query, ["drive_code", "title", "job_role"], input.q);
  const { data, error, count } = await query;
  if (error) {
    logger.error("Platform drives list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Placement data.");
  }
  const total = count ?? 0;
  const items = (data ?? []).map((row) => {
    const company = Array.isArray(row.placement_companies)
      ? row.placement_companies[0]
      : row.placement_companies;
    return {
      id: row.id,
      drive_code: row.drive_code,
      title: row.title,
      job_role: row.job_role,
      company: company?.company_name ?? null,
      status: row.status,
      registration_opens_at: row.registration_opens_at,
      registration_deadline: row.registration_deadline,
      created_at: row.created_at,
    };
  });
  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

export async function listPlatformCandidates(input: {
  q?: string;
  status?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
}): Promise<PlatformDataListResult<Record<string, unknown>>> {
  const session = await requireGlobalSuperAdmin();
  const { safePage, safeSize, from, to } = pageBounds(
    input.page ?? 1,
    input.pageSize ?? PLATFORM_DATA_DEFAULT_PAGE_SIZE,
  );
  const sort = parseListSort(
    input.sort,
    { created_at: "created_at", status: "status" },
    { column: "created_at", ascending: false },
  );
  const supabase = await createAuthenticatedServerClient();
  const campusId = await selectedCampusId();
  const institutionId = session.user.institution_id;
  let query = supabase
    .from("placement_registrations")
    .select(
      "id, status, responded_at, created_at, drive_id, student_id, placement_drives!placement_registrations_drive_id_fkey(drive_code, title)",
      { count: "exact" },
    )
    .order(sort.column, { ascending: sort.ascending })
    .order("id", { ascending: true })
    .range(from, to);
  if (campusId) query = query.eq("campus_id", campusId);
  if (input.status && input.status !== "ALL") query = query.eq("status", input.status);
  const term = input.q?.trim();
  if (term) {
    const identityIds = await journeyIdentityIdsMatchingSearch(supabase, institutionId, term);
    const statusFilter = postgrestIlikeOr(["status"], term);
    const parts: string[] = [];
    if (identityIds.length) parts.push(`student_id.in.(${identityIds.join(",")})`);
    if (statusFilter) parts.push(statusFilter);
    if (!parts.length) {
      return emptyList(safePage, safeSize);
    }
    query = query.or(parts.join(","));
  }
  const { data, error, count } = await query;
  if (error) {
    logger.error("Platform candidates list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Placement data.");
  }
  const displays = await loadPlacementJourneyStudentDisplays(
    supabase,
    institutionId,
    (data ?? []).map((row) => String(row.student_id)),
  );
  const total = count ?? 0;
  const items = (data ?? []).map((row) => {
    const display = displays.get(String(row.student_id));
    const drive = Array.isArray(row.placement_drives) ? row.placement_drives[0] : row.placement_drives;
    return {
      id: row.id,
      student: display?.name ?? null,
      register_number: display?.registerNumber ?? null,
      drive_code: drive?.drive_code ?? null,
      drive_title: drive?.title ?? null,
      status: row.status,
      responded_at: row.responded_at,
      created_at: row.created_at,
    };
  });
  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

export type PlatformPlacementOutcomesDto = {
  offers: Record<string, unknown>[];
  summary: { totalOffers: number; acceptedOffers: number; joinedOffers: number };
};

export async function getPlatformPlacementOutcomes(): Promise<PlatformPlacementOutcomesDto> {
  const session = await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const campusId = await selectedCampusId();
  let request = supabase
    .from("placement_offers")
    .select(
      "id, status, offered_role, offer_date, expected_joining_date, created_at, drive_id, student_id, company_id",
    )
    .order("created_at", { ascending: false })
    .limit(200);
  if (campusId) request = request.eq("campus_id", campusId);
  const { data, error } = await request;
  if (error) {
    logger.error("Platform placement outcomes failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Placement data.");
  }
  const displays = await loadPlacementJourneyStudentDisplays(
    supabase,
    session.user.institution_id,
    (data ?? []).map((row) => String(row.student_id)),
  );
  const companies = await companyNameByIds(
    supabase,
    (data ?? []).map((row) => String(row.company_id ?? "")),
  );
  const offers = (data ?? []).map((row) => {
    const display = displays.get(String(row.student_id));
    return {
      id: row.id,
      student: display?.name ?? null,
      register_number: display?.registerNumber ?? null,
      company: row.company_id ? companies.get(String(row.company_id)) ?? null : null,
      offered_role: row.offered_role,
      status: row.status,
      offer_date: row.offer_date,
      expected_joining_date: row.expected_joining_date,
      created_at: row.created_at,
    };
  });
  return {
    offers,
    summary: {
      totalOffers: offers.length,
      acceptedOffers: offers.filter((row) => row.status === "ACCEPTED").length,
      joinedOffers: offers.filter((row) => row.status === "JOINED").length,
    },
  };
}

export async function listPlatformHandovers(input: {
  q?: string;
  status?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
}): Promise<PlatformDataListResult<Record<string, unknown>>> {
  await requireGlobalSuperAdmin();
  const { safePage, safeSize, from, to } = pageBounds(
    input.page ?? 1,
    input.pageSize ?? PLATFORM_DATA_DEFAULT_PAGE_SIZE,
  );
  const sort = parseListSort(
    input.sort,
    { created_at: "created_at", completed_at: "completed_at", status: "status" },
    { column: "created_at", ascending: false },
  );
  const supabase = await createAuthenticatedServerClient();
  const campusId = await selectedCampusId();
  const campusView = await loadSuperAdminCampusView();
  const campusName = campusView?.selected?.name ?? null;
  let query = supabase
    .from("admission_student_handovers")
    .select(
      `id, status, completed_at, created_at, started_at, academic_enrollment_id,
       student_academic_enrolments!inner(
         status,
         sections!inner(campus_id, name, code),
         student_profiles(full_name, register_number),
         programmes(name, code)
       )`,
      { count: "exact" },
    )
    .order(sort.column, { ascending: sort.ascending, nullsFirst: false })
    .order("id", { ascending: true })
    .range(from, to);
  if (campusId) {
    query = query.eq("student_academic_enrolments.sections.campus_id", campusId);
  }
  if (input.status && input.status !== "ALL") query = query.eq("status", input.status);
  query = applyIlikeOr(query, ["status"], input.q);
  const { data, error, count } = await query;
  if (error) {
    logger.error("Platform handovers list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Admissions data.");
  }
  const total = count ?? 0;
  const items = (data ?? []).map((row) => {
    const enrolment = Array.isArray(row.student_academic_enrolments)
      ? row.student_academic_enrolments[0]
      : row.student_academic_enrolments;
    const student = enrolment
      ? Array.isArray(enrolment.student_profiles)
        ? enrolment.student_profiles[0]
        : enrolment.student_profiles
      : null;
    const programme = enrolment
      ? Array.isArray(enrolment.programmes)
        ? enrolment.programmes[0]
        : enrolment.programmes
      : null;
    const section = enrolment
      ? Array.isArray(enrolment.sections)
        ? enrolment.sections[0]
        : enrolment.sections
      : null;
    return {
      id: row.id,
      student: student?.full_name ?? null,
      register_number: student?.register_number ?? null,
      programme: programme?.name ?? programme?.code ?? null,
      campus: campusName ?? section?.name ?? null,
      academic_status: enrolment?.status ?? null,
      handover_status: row.status,
      completed_at: row.completed_at,
      created_at: row.created_at,
    };
  });
  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

export async function listPlatformOffers(input: {
  q?: string;
  status?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
}): Promise<PlatformDataListResult<Record<string, unknown>>> {
  const session = await requireGlobalSuperAdmin();
  const { safePage, safeSize, from, to } = pageBounds(
    input.page ?? 1,
    input.pageSize ?? PLATFORM_DATA_DEFAULT_PAGE_SIZE,
  );
  const sort = parseListSort(
    input.sort,
    { created_at: "created_at", offer_date: "offer_date", status: "status" },
    { column: "created_at", ascending: false },
  );
  const supabase = await createAuthenticatedServerClient();
  const campusId = await selectedCampusId();
  const institutionId = session.user.institution_id;
  let query = supabase
    .from("placement_offers")
    .select(
      "id, status, offered_role, offer_date, expected_joining_date, created_at, drive_id, student_id, company_id",
      { count: "exact" },
    )
    .order(sort.column, { ascending: sort.ascending, nullsFirst: false })
    .order("id", { ascending: true })
    .range(from, to);
  if (campusId) query = query.eq("campus_id", campusId);
  if (input.status && input.status !== "ALL") query = query.eq("status", input.status);
  const term = input.q?.trim();
  if (term) {
    const identityIds = await journeyIdentityIdsMatchingSearch(supabase, institutionId, term);
    const columnFilter = postgrestIlikeOr(["offered_role", "status"], term);
    const parts: string[] = [];
    if (identityIds.length) parts.push(`student_id.in.(${identityIds.join(",")})`);
    if (columnFilter) parts.push(columnFilter);
    if (!parts.length) {
      return emptyList(safePage, safeSize);
    }
    query = query.or(parts.join(","));
  }
  const { data, error, count } = await query;
  if (error) {
    logger.error("Platform offers list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Placement data.");
  }
  const displays = await loadPlacementJourneyStudentDisplays(
    supabase,
    institutionId,
    (data ?? []).map((row) => String(row.student_id)),
  );
  const companies = await companyNameByIds(
    supabase,
    (data ?? []).map((row) => String(row.company_id ?? "")),
  );
  const total = count ?? 0;
  const items = (data ?? []).map((row) => {
    const display = displays.get(String(row.student_id));
    return {
      id: row.id,
      student: display?.name ?? null,
      register_number: display?.registerNumber ?? null,
      company: row.company_id ? companies.get(String(row.company_id)) ?? null : null,
      offered_role: row.offered_role,
      status: row.status,
      offer_date: row.offer_date,
      created_at: row.created_at,
    };
  });
  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

export async function listPlatformBatches(input: {
  q?: string;
  status?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
}): Promise<PlatformDataListResult<Record<string, unknown>>> {
  await requireGlobalSuperAdmin();
  const { safePage, safeSize, from, to } = pageBounds(
    input.page ?? 1,
    input.pageSize ?? PLATFORM_DATA_DEFAULT_PAGE_SIZE,
  );
  const sort = parseListSort(
    input.sort,
    { name: "name", code: "code", status: "status" },
    { column: "name", ascending: true },
  );
  const supabase = await createAuthenticatedServerClient();
  const campusId = await selectedCampusId();
  const campusView = await loadSuperAdminCampusView();
  const campusName = campusView?.selected?.name ?? null;
  const batchCampus = academicDatasetCampusFilter("batches", campusId);
  let query = supabase
    .from("batches")
    .select("id, code, name, status, programme_id, programmes(name, code)", { count: "exact" })
    .order(sort.column, { ascending: sort.ascending })
    .order("id", { ascending: true })
    .range(from, to);
  if (batchCampus) query = query.eq(batchCampus.column, batchCampus.value);
  if (input.status && input.status !== "ALL") query = query.eq("status", input.status);
  query = applyIlikeOr(query, ["code", "name"], input.q);
  const { data, error, count } = await query;
  if (error) {
    logger.error("Platform batches list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Academics data.");
  }
  const total = count ?? 0;
  const items = (data ?? []).map((row) => {
    const programme = Array.isArray(row.programmes) ? row.programmes[0] : row.programmes;
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      programme: programme?.name ?? programme?.code ?? null,
      campus: campusName,
      status: row.status,
    };
  });
  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

export async function listPlatformSections(input: {
  q?: string;
  status?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
}): Promise<PlatformDataListResult<Record<string, unknown>>> {
  await requireGlobalSuperAdmin();
  const { safePage, safeSize, from, to } = pageBounds(
    input.page ?? 1,
    input.pageSize ?? PLATFORM_DATA_DEFAULT_PAGE_SIZE,
  );
  const sort = parseListSort(
    input.sort,
    { name: "name", code: "code", status: "status" },
    { column: "name", ascending: true },
  );
  const supabase = await createAuthenticatedServerClient();
  const campusId = await selectedCampusId();
  const campusView = await loadSuperAdminCampusView();
  const campusName = campusView?.selected?.name ?? null;
  const sectionCampus = academicDatasetCampusFilter("sections", campusId);
  let query = supabase
    .from("sections")
    .select("id, code, name, status, batch_id, batches(name, code)", { count: "exact" })
    .order(sort.column, { ascending: sort.ascending })
    .order("id", { ascending: true })
    .range(from, to);
  if (sectionCampus) query = query.eq(sectionCampus.column, sectionCampus.value);
  if (input.status && input.status !== "ALL") query = query.eq("status", input.status);
  query = applyIlikeOr(query, ["code", "name"], input.q);
  const { data, error, count } = await query;
  if (error) {
    logger.error("Platform sections list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Academics data.");
  }
  const total = count ?? 0;
  const items = (data ?? []).map((row) => {
    const batch = Array.isArray(row.batches) ? row.batches[0] : row.batches;
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      batch: batch?.name ?? batch?.code ?? null,
      campus: campusName,
      status: row.status,
    };
  });
  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

export async function listPlatformEnrolments(input: {
  q?: string;
  status?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
}): Promise<PlatformDataListResult<Record<string, unknown>>> {
  await requireGlobalSuperAdmin();
  const { safePage, safeSize, from, to } = pageBounds(
    input.page ?? 1,
    input.pageSize ?? PLATFORM_DATA_DEFAULT_PAGE_SIZE,
  );
  const sort = parseListSort(
    input.sort,
    { created_at: "created_at", status: "status" },
    { column: "created_at", ascending: false },
  );
  const supabase = await createAuthenticatedServerClient();
  const campusId = await selectedCampusId();
  const campusView = await loadSuperAdminCampusView();
  const campusName = campusView?.selected?.name ?? null;
  let query = supabase
    .from("student_academic_enrolments")
    .select(
      "id, status, created_at, student_profiles(full_name, register_number), programmes(name, code), batches(name, code), semesters(name), sections!inner(campus_id, name, code)",
      { count: "exact" },
    )
    .order(sort.column, { ascending: sort.ascending })
    .order("id", { ascending: true })
    .range(from, to);
  if (campusId) query = query.eq("sections.campus_id", campusId);
  if (input.status && input.status !== "ALL") query = query.eq("status", input.status);
  query = applyIlikeOr(query, ["status"], input.q);
  const { data, error, count } = await query;
  if (error) {
    logger.error("Platform enrolments list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Academics data.");
  }
  const total = count ?? 0;
  const items = (data ?? []).map((row) => {
    const student = Array.isArray(row.student_profiles)
      ? row.student_profiles[0]
      : row.student_profiles;
    const programme = Array.isArray(row.programmes) ? row.programmes[0] : row.programmes;
    const batch = Array.isArray(row.batches) ? row.batches[0] : row.batches;
    const semester = Array.isArray(row.semesters) ? row.semesters[0] : row.semesters;
    const section = Array.isArray(row.sections) ? row.sections[0] : row.sections;
    return {
      id: row.id,
      student: student?.full_name ?? null,
      register_number: student?.register_number ?? null,
      programme: programme?.name ?? programme?.code ?? null,
      batch: batch?.name ?? batch?.code ?? null,
      semester: semester?.name ?? null,
      section: section?.name ?? section?.code ?? null,
      campus: campusName,
      status: row.status,
      created_at: row.created_at,
    };
  });
  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

export async function listPlatformAttendance(input: {
  q?: string;
  status?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
}): Promise<PlatformDataListResult<Record<string, unknown>>> {
  await requireGlobalSuperAdmin();
  const { safePage, safeSize, from, to } = pageBounds(
    input.page ?? 1,
    input.pageSize ?? PLATFORM_DATA_DEFAULT_PAGE_SIZE,
  );
  const sort = parseListSort(
    input.sort,
    { attendance_date: "attendance_date", created_at: "created_at", status: "status" },
    { column: "attendance_date", ascending: false },
  );
  const supabase = await createAuthenticatedServerClient();
  const campusId = await selectedCampusId();
  const campusView = await loadSuperAdminCampusView();
  const campusName = campusView?.selected?.name ?? null;
  const attendanceCampus = academicDatasetCampusFilter("attendance", campusId);
  let query = supabase
    .from("academic_attendance_sessions")
    .select(
      "id, attendance_date, status, mode, created_at, subject_id, section_id, subjects(name, code), sections!inner(campus_id, name, code)",
      { count: "exact" },
    )
    .order(sort.column, { ascending: sort.ascending, nullsFirst: false })
    .order("id", { ascending: true })
    .range(from, to);
  if (attendanceCampus) query = query.eq(attendanceCampus.column, attendanceCampus.value);
  if (input.status && input.status !== "ALL") query = query.eq("status", input.status);
  query = applyIlikeOr(query, ["status", "mode"], input.q);
  const { data, error, count } = await query;
  if (error) {
    logger.error("Platform attendance list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Academics data.");
  }
  const total = count ?? 0;
  const items = (data ?? []).map((row) => {
    const subject = Array.isArray(row.subjects) ? row.subjects[0] : row.subjects;
    const section = Array.isArray(row.sections) ? row.sections[0] : row.sections;
    return {
      id: row.id,
      attendance_date: row.attendance_date,
      section: section?.name ?? section?.code ?? null,
      subject: subject?.name ?? subject?.code ?? null,
      mode: row.mode ?? null,
      campus: campusName,
      status: row.status,
      created_at: row.created_at,
    };
  });
  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

export async function listPlatformAssessments(input: {
  q?: string;
  status?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
}): Promise<PlatformDataListResult<Record<string, unknown>>> {
  await requireGlobalSuperAdmin();
  const { safePage, safeSize, from, to } = pageBounds(
    input.page ?? 1,
    input.pageSize ?? PLATFORM_DATA_DEFAULT_PAGE_SIZE,
  );
  const sort = parseListSort(
    input.sort,
    { created_at: "created_at", status: "status", title: "title" },
    { column: "created_at", ascending: false },
  );
  const supabase = await createAuthenticatedServerClient();
  const campusId = await selectedCampusId();
  const campusView = await loadSuperAdminCampusView();
  const campusName = campusView?.selected?.name ?? null;
  const assessmentCampus = academicDatasetCampusFilter("assessments", campusId);
  let query = supabase
    .from("academic_assessments")
    .select(
      "id, title, status, marks_status, assessment_type, created_at, subject_id, subjects(name, code), sections!inner(campus_id, name, code)",
      { count: "exact" },
    )
    .order(sort.column, { ascending: sort.ascending })
    .order("id", { ascending: true })
    .range(from, to);
  if (assessmentCampus) query = query.eq(assessmentCampus.column, assessmentCampus.value);
  if (input.status && input.status !== "ALL") query = query.eq("status", input.status);
  query = applyIlikeOr(query, ["title", "status"], input.q);
  const { data, error, count } = await query;
  if (error) {
    logger.error("Platform assessments list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Academics data.");
  }
  const total = count ?? 0;
  const items = (data ?? []).map((row) => {
    const subject = Array.isArray(row.subjects) ? row.subjects[0] : row.subjects;
    const section = Array.isArray(row.sections) ? row.sections[0] : row.sections;
    return {
      id: row.id,
      title: row.title,
      subject: subject?.name ?? subject?.code ?? null,
      section: section?.name ?? section?.code ?? null,
      campus: campusName,
      assessment_type: row.assessment_type ?? null,
      status: row.status,
      marks_status: row.marks_status ?? null,
      created_at: row.created_at,
    };
  });
  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}

export async function listPlatformProgrammes(input: {
  q?: string;
  status?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
}): Promise<PlatformDataListResult<Record<string, unknown>>> {
  await requireGlobalSuperAdmin();
  const { safePage, safeSize, from, to } = pageBounds(
    input.page ?? 1,
    input.pageSize ?? PLATFORM_DATA_DEFAULT_PAGE_SIZE,
  );
  const sort = parseListSort(
    input.sort,
    { code: "code", name: "name", status: "status" },
    { column: "code", ascending: true },
  );
  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("programmes")
    .select("id, code, name, status", { count: "exact" })
    .order(sort.column, { ascending: sort.ascending })
    .order("id", { ascending: true })
    .range(from, to);
  if (input.status && input.status !== "ALL") query = query.eq("status", input.status);
  query = applyIlikeOr(query, ["code", "name"], input.q);
  const { data, error, count } = await query;
  if (error) {
    logger.error("Platform programmes list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load Academics data.");
  }
  const total = count ?? 0;
  return {
    items: data ?? [],
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}
