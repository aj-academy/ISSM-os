import "server-only";

import {
  mapAcademicComplianceDbError,
  type AcademicComplianceMutationResult,
} from "@/lib/academic/document-compliance-db-errors";
import type { ComplianceRequirementsQuery } from "@/lib/academic/document-compliance-query";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import {
  academicComplianceRequirementUpsertSchema,
  validateAcademicComplianceRequirementUpsert,
} from "@/lib/validation/academic-document-compliance";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { maybeNotifyAcademicUsers } from "@/server/services/notifications/academics-notify";
import {
  canManageAcademicComplianceRequirements,
  type AcademicComplianceRequirementUpsertInput,
  type AcademicDocumentAccessRole,
  type AcademicDocumentAllowedMime,
  type AcademicDocumentRequirement,
} from "@/types/academic-document-compliance";

type RequirementRow = {
  id: string;
  institution_id: string;
  title: string;
  description: string | null;
  category: string;
  requirement_level: string;
  campus_id: string | null;
  programme_id: string | null;
  academic_year_id: string | null;
  batch_id: string | null;
  semester_id: string | null;
  section_id: string | null;
  due_at: string | null;
  allowed_mime_types: string[] | null;
  max_file_size_bytes: number;
  status: string;
  display_order: number;
  created_at: string;
  updated_at: string;
  created_by: string;
  updated_by: string | null;
  deactivated_at: string | null;
  deactivated_by: string | null;
};

const REQUIREMENT_SELECT =
  "id, institution_id, title, description, category, requirement_level, campus_id, programme_id, academic_year_id, batch_id, semester_id, section_id, due_at, allowed_mime_types, max_file_size_bytes, status, display_order, created_at, updated_at, created_by, updated_by, deactivated_at, deactivated_by";

export function toRequirement(row: RequirementRow): AcademicDocumentRequirement {
  return {
    id: row.id,
    institutionId: row.institution_id,
    title: row.title,
    description: row.description,
    category: row.category as AcademicDocumentRequirement["category"],
    requirementLevel: row.requirement_level as AcademicDocumentRequirement["requirementLevel"],
    campusId: row.campus_id,
    programmeId: row.programme_id,
    academicYearId: row.academic_year_id,
    batchId: row.batch_id,
    semesterId: row.semester_id,
    sectionId: row.section_id,
    dueAt: row.due_at,
    allowedMimeTypes: (row.allowed_mime_types ?? []) as AcademicDocumentAllowedMime[],
    maxFileSizeBytes: Number(row.max_file_size_bytes),
    status: row.status as AcademicDocumentRequirement["status"],
    displayOrder: Number(row.display_order),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    deactivatedAt: row.deactivated_at,
    deactivatedBy: row.deactivated_by,
  };
}

export type ListRequirementsResult = {
  items: AcademicDocumentRequirement[];
  total: number;
  persistence: "READY" | "NOT_CONFIGURED";
  message: string | null;
};

export async function listAcademicDocumentRequirements(
  role: AcademicDocumentAccessRole,
  query: ComplianceRequirementsQuery,
): Promise<ListRequirementsResult> {
  if (!canManageAcademicComplianceRequirements(role) && role !== "FACULTY_COORDINATOR") {
    throw new AppError("FORBIDDEN", "You do not have permission to view requirements.");
  }
  if (!isPublicSupabaseConfigured()) {
    return {
      items: [],
      total: 0,
      persistence: "NOT_CONFIGURED",
      message: "Document compliance is unavailable until Supabase is configured.",
    };
  }

  const supabase = await createAuthenticatedServerClient();
  const page = Math.max(1, query.page);
  const pageSize = Math.max(1, Math.min(100, query.pageSize || DEFAULT_PAGE_SIZE));
  const from = (page - 1) * pageSize;

  let builder = supabase
    .from("academic_document_requirements")
    .select(REQUIREMENT_SELECT, { count: "exact" })
    .order("display_order", { ascending: true })
    .order("updated_at", { ascending: false })
    .range(from, from + pageSize - 1);

  if (query.status !== "ALL") builder = builder.eq("status", query.status);
  if (query.category !== "ALL") builder = builder.eq("category", query.category);
  if (query.level !== "ALL") builder = builder.eq("requirement_level", query.level);
  if (query.campusId) builder = builder.eq("campus_id", query.campusId);
  if (query.programmeId) builder = builder.eq("programme_id", query.programmeId);
  if (query.academicYearId) builder = builder.eq("academic_year_id", query.academicYearId);
  const search = postgrestIlikeOr(["title", "description"], query.q);
  if (search) builder = builder.or(search);

  const { data, error, count } = await builder;
  if (error) {
    throw new AppError("INTERNAL_ERROR", "Document requirements could not be loaded.");
  }

  return {
    items: (data ?? []).map((row) => toRequirement(row as RequirementRow)),
    total: count ?? 0,
    persistence: "READY",
    message: null,
  };
}

export async function upsertAcademicDocumentRequirement(
  role: AcademicDocumentAccessRole,
  input: AcademicComplianceRequirementUpsertInput,
): Promise<AcademicComplianceMutationResult<AcademicDocumentRequirement>> {
  if (!canManageAcademicComplianceRequirements(role)) {
    return {
      ok: false,
      code: "COMPLIANCE_FORBIDDEN",
      message: "Only Academics Admin can manage document requirements.",
    };
  }
  const issues = validateAcademicComplianceRequirementUpsert(input);
  if (issues.length > 0) {
    return {
      ok: false,
      code: "COMPLIANCE_VALIDATION",
      message: issues[0]?.message ?? "Requirement input is invalid.",
    };
  }
  const parsed = academicComplianceRequirementUpsertSchema.parse(input);
  const supabase = await createAuthenticatedServerClient();

  /**
   * RPC argument names (named PostgREST params). Assumed order for migration alignment:
   * p_id, p_title, p_description, p_category, p_requirement_level,
   * p_campus_id, p_programme_id, p_academic_year_id, p_batch_id, p_semester_id, p_section_id,
   * p_due_at, p_allowed_mime_types, p_max_file_size_bytes, p_display_order
   */
  const { data, error } = await supabase.rpc("upsert_academic_document_requirement", {
    p_id: parsed.id,
    p_title: parsed.title,
    p_description: parsed.description,
    p_category: parsed.category,
    p_requirement_level: parsed.requirementLevel,
    p_campus_id: parsed.campusId,
    p_programme_id: parsed.programmeId,
    p_academic_year_id: parsed.academicYearId,
    p_batch_id: parsed.batchId,
    p_semester_id: parsed.semesterId,
    p_section_id: parsed.sectionId,
    p_due_at: parsed.dueAt,
    p_allowed_mime_types: parsed.allowedMimeTypes,
    p_max_file_size_bytes: parsed.maxFileSizeBytes,
    p_display_order: parsed.displayOrder,
  });

  if (error) return mapAcademicComplianceDbError(error);
  const requirement = toRequirement(data as RequirementRow);
  await maybeNotifyAcademicUsers({
    eventKey: "DOCUMENT_REQUESTED",
    sourceEntityId: requirement.id,
    metadata: { title: requirement.title },
  });
  return { ok: true, data: requirement };
}

export async function deactivateAcademicDocumentRequirement(
  role: AcademicDocumentAccessRole,
  requirementId: string,
): Promise<AcademicComplianceMutationResult<AcademicDocumentRequirement>> {
  if (!canManageAcademicComplianceRequirements(role)) {
    return {
      ok: false,
      code: "COMPLIANCE_FORBIDDEN",
      message: "Only Academics Admin can deactivate document requirements.",
    };
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("deactivate_academic_document_requirement", {
    p_id: requirementId,
  });
  if (error) return mapAcademicComplianceDbError(error);
  const requirement = toRequirement(data as RequirementRow);
  await maybeNotifyAcademicUsers({
    eventKey: "DOCUMENT_REQUESTED",
    sourceEntityId: requirement.id,
    metadata: { title: requirement.title },
  });
  return { ok: true, data: requirement };
}
