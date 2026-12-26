import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { listOffset, type ListQuery } from "@/lib/pagination";
import type { PlacementCompanyOrderColumn } from "@/lib/placement/company-directory";
import { sanitizeSearchTerm } from "@/lib/search";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import {
  companyInputSchema,
  companyStatusSchema,
  zodFieldErrors,
} from "@/lib/validation/placement";
import { writeAuditLog } from "@/server/audit/write-audit";
import { assertCanManagePlacementCompanies } from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import { type SessionUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  companyAuditSnapshot,
  type PlacementCompany,
  type PlacementCompanyListItem,
} from "@/types/placement";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

async function requireManager() {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanManagePlacementCompanies(session.roles);
  return session;
}

function parseCompanyInput(input: unknown) {
  const parsed = companyInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  return parsed.data;
}

function mapCompanyWriteError(error: { code?: string; message?: string }) {
  if (isMissingCompanyAddressColumn(error)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Company address cannot be saved until the placement company address update is applied. Other company details were not changed.",
    );
  }
  if (error.code === "23505") {
    throw new AppError("CONFLICT", "A company with this code or name already exists.");
  }
  throw new AppError("INTERNAL_ERROR");
}

/** PostgREST/Postgres signal that company_address is not on this database yet. */
export function isMissingCompanyAddressColumn(error: { code?: string; message?: string } | null) {
  const message = error?.message ?? "";
  return (
    error?.code === "42703" ||
    error?.code === "PGRST204" ||
    (/company_address/i.test(message) &&
      /does not exist|schema cache|could not find/i.test(message))
  );
}

const COMPANY_COLUMNS_WITH_ADDRESS =
  "id, institution_id, company_code, company_name, industry, website, company_address, contact_person_name, contact_person_role, contact_person_email, contact_person_mobile, internal_notes, status, created_at, updated_at";
const COMPANY_COLUMNS_WITHOUT_ADDRESS = COMPANY_COLUMNS_WITH_ADDRESS.replace(
  "website, company_address, ",
  "website, ",
);

async function audit(
  session: SessionUser,
  action: "PLACEMENT_COMPANY_CREATED" | "PLACEMENT_COMPANY_UPDATED" | "PLACEMENT_COMPANY_STATUS_CHANGED",
  entityId: string,
  before?: Record<string, unknown> | null,
  after?: Record<string, unknown> | null,
) {
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action,
    entityType: "PLACEMENT_COMPANY",
    entityId,
    before,
    after,
  });
}

function toWriteRow(
  institutionId: string,
  actorUserId: string,
  data: ReturnType<typeof parseCompanyInput>,
  mode: "insert" | "update",
) {
  const row: Record<string, unknown> = {
    company_name: data.companyName,
    industry: data.industry,
    website: data.website,
    status: data.status,
    contact_person_name: data.contactPersonName,
    contact_person_role: data.contactPersonRole,
    contact_person_email: data.contactPersonEmail,
    contact_person_mobile: data.contactPersonMobile,
    internal_notes: data.internalNotes,
    company_address: data.companyAddress,
    updated_by: actorUserId,
  };
  if (mode === "insert") {
    row.institution_id = institutionId;
    row.created_by = actorUserId;
  }
  return row;
}

export async function listPlacementCompanies(
  query: ListQuery,
  order: { column: PlacementCompanyOrderColumn; ascending: boolean } = {
    column: "updated_at",
    ascending: false,
  },
) {
  const session = await requireManager();
  const supabase = await createAuthenticatedServerClient();
  const from = listOffset(query);
  const buildRequest = (columns: string) => {
    let request = supabase
      .from("placement_companies")
      .select(columns, { count: "exact" })
      .eq("institution_id", session.user.institution_id)
      .order(order.column, { ascending: order.ascending })
      .order("id", { ascending: true })
      .range(from, from + query.pageSize - 1);
    if (query.status !== "ALL") request = request.eq("status", query.status);
    if (query.search) {
      const term = sanitizeSearchTerm(query.search);
      const filters = postgrestIlikeOr(["company_code", "company_name", "industry"], term);
      if (filters) request = request.or(filters);
    }
    return request;
  };
  const request = buildRequest(COMPANY_COLUMNS_WITH_ADDRESS);

  let { data, error, count } = await request;
  if (error && isMissingCompanyAddressColumn(error)) {
    const fallback = await buildRequest(COMPANY_COLUMNS_WITHOUT_ADDRESS);
    data = fallback.data;
    error = fallback.error;
    count = fallback.count;
  }
  if (error) {
    logger.error("Placement company list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return { items: (data ?? []) as unknown as PlacementCompanyListItem[], total: count ?? 0 };
}

export async function getPlacementCompany(id: string) {
  const session = await requireManager();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("placement_companies")
    .select("*")
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error) {
    logger.error("Placement company get failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Company was not found.");
  }
  return data as PlacementCompany;
}

export async function createPlacementCompany(input: unknown, requestedInstitutionId?: string) {
  const session = await requireManager();
  const institutionId = resolveInstitutionId(session.user.institution_id, requestedInstitutionId);
  const data = parseCompanyInput(input);
  const supabase = await createAuthenticatedServerClient();
  const payload = toWriteRow(institutionId, session.user.id, data, "insert");
  let { data: row, error } = await supabase
    .from("placement_companies")
    .insert(payload)
    .select("id, company_code, company_name, status, industry")
    .single();
  if (error && isMissingCompanyAddressColumn(error) && !data.companyAddress) {
    const { company_address: _address, ...withoutAddress } = payload;
    const retry = await supabase
      .from("placement_companies")
      .insert(withoutAddress)
      .select("id, company_code, company_name, status, industry")
      .single();
    row = retry.data;
    error = retry.error;
  }
  if (error) mapCompanyWriteError(error);
  await audit(session, "PLACEMENT_COMPANY_CREATED", row!.id, null, companyAuditSnapshot(row!));
  return row;
}

export async function updatePlacementCompany(id: string, input: unknown) {
  const session = await requireManager();
  const data = parseCompanyInput(input);
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("placement_companies")
    .select("id, company_code, company_name, status, industry")
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) {
    throw new AppError("NOT_FOUND", "Company was not found.");
  }
  const payload = toWriteRow(session.user.institution_id, session.user.id, data, "update");
  let { data: row, error } = await supabase
    .from("placement_companies")
    .update(payload)
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .select("id, company_code, company_name, status, industry")
    .single();
  if (error && isMissingCompanyAddressColumn(error) && !data.companyAddress) {
    const { company_address: _address, ...withoutAddress } = payload;
    const retry = await supabase
      .from("placement_companies")
      .update(withoutAddress)
      .eq("id", id)
      .eq("institution_id", session.user.institution_id)
      .select("id, company_code, company_name, status, industry")
      .single();
    row = retry.data;
    error = retry.error;
  }
  if (error) mapCompanyWriteError(error);
  await audit(
    session,
    "PLACEMENT_COMPANY_UPDATED",
    id,
    companyAuditSnapshot(before),
    companyAuditSnapshot(row!),
  );
  return row;
}

export async function setPlacementCompanyStatus(input: unknown) {
  const session = await requireManager();
  const parsed = companyStatusSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("placement_companies")
    .select("id, company_code, company_name, status, industry")
    .eq("id", parsed.data.id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) {
    throw new AppError("NOT_FOUND", "Company was not found.");
  }
  const { data: row, error } = await supabase
    .from("placement_companies")
    .update({
      status: parsed.data.status,
      updated_by: session.user.id,
    })
    .eq("id", parsed.data.id)
    .eq("institution_id", session.user.institution_id)
    .select("id, company_code, company_name, status, industry")
    .single();
  if (error) mapCompanyWriteError(error);
  await audit(
    session,
    "PLACEMENT_COMPANY_STATUS_CHANGED",
    parsed.data.id,
    companyAuditSnapshot(before),
    companyAuditSnapshot(row!),
  );
  return row;
}
