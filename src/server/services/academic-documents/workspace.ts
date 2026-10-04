import "server-only";

import type { SessionUser } from "@/server/authz/require-user";
import type { AcademicDocumentAccessRole, AcademicDocumentMetadata } from "@/types/academic-documents";
import { getAcademicDocumentsService } from "@/server/services/academic-documents/service";
import type { AcademicDocumentsPersistence } from "@/lib/academic/documents-service-contract";
import {
  canArchiveAcademicDocuments,
  canUploadAcademicDocuments,
} from "@/lib/academic/documents-service-contract";
import { ACADEMIC_DOCUMENT_CATEGORY_LABELS, ACADEMIC_DOCUMENT_CATEGORIES } from "@/types/academic-documents";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export type DocumentsSelfOwner = {
  ownerType: "STUDENT" | "FACULTY";
  ownerProfileId: string;
  label: string;
};

export type DocumentsOwnerOption = {
  ownerType: "STUDENT" | "FACULTY";
  ownerProfileId: string;
  label: string;
};

export type DocumentsPageData = {
  role: AcademicDocumentAccessRole;
  persistence: AcademicDocumentsPersistence;
  items: AcademicDocumentMetadata[];
  message: string | null;
  canUpload: boolean;
  canArchive: boolean;
  uploadEnabled: boolean;
  categories: Array<{ value: string; label: string }>;
  /** When set, upload form binds to the signed-in profile (no raw UUID field). */
  selfOwner: DocumentsSelfOwner | null;
  /** Admin/coordinator selectable owners (labeled — no raw UUID typing). */
  ownerOptions: DocumentsOwnerOption[];
};

async function resolveSelfDocumentOwner(
  session: SessionUser,
  role: AcademicDocumentAccessRole,
): Promise<DocumentsSelfOwner | null> {
  if (role !== "STUDENT" && role !== "FACULTY") return null;
  const supabase = await createAuthenticatedServerClient();
  if (role === "STUDENT") {
    const { data } = await supabase
      .from("student_profiles")
      .select("id, full_name")
      .eq("user_id", session.user.id)
      .maybeSingle();
    if (!data?.id) return null;
    return {
      ownerType: "STUDENT",
      ownerProfileId: String(data.id),
      label: String(data.full_name ?? "My student profile"),
    };
  }
  const { data } = await supabase
    .from("faculty_profiles")
    .select("id, full_name")
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (!data?.id) return null;
  return {
    ownerType: "FACULTY",
    ownerProfileId: String(data.id),
    label: String(data.full_name ?? "My faculty profile"),
  };
}

async function loadOwnerOptions(role: AcademicDocumentAccessRole): Promise<DocumentsOwnerOption[]> {
  if (role !== "ACADEMIC_ADMIN" && role !== "FACULTY_COORDINATOR") return [];
  const supabase = await createAuthenticatedServerClient();
  const [{ data: students }, { data: faculty }] = await Promise.all([
    supabase
      .from("student_profiles")
      .select("id, full_name, register_number")
      .eq("status", "ACTIVE")
      .order("full_name")
      .limit(200),
    supabase
      .from("faculty_profiles")
      .select("id, full_name, employee_id")
      .eq("status", "ACTIVE")
      .order("full_name")
      .limit(200),
  ]);
  return [
    ...(students ?? []).map((row) => ({
      ownerType: "STUDENT" as const,
      ownerProfileId: String(row.id),
      label: `Student · ${row.full_name} (${row.register_number})`,
    })),
    ...(faculty ?? []).map((row) => ({
      ownerType: "FACULTY" as const,
      ownerProfileId: String(row.id),
      label: `Faculty · ${row.full_name} (${row.employee_id})`,
    })),
  ];
}

export async function loadDocumentsListPage(
  session: SessionUser,
  role: AcademicDocumentAccessRole,
): Promise<DocumentsPageData> {
  const service = getAcademicDocumentsService();
  const listed = await service.listDocuments(role);
  const canUpload = canUploadAcademicDocuments(role);
  const canArchive = canArchiveAcademicDocuments(role);
  const selfOwner = await resolveSelfDocumentOwner(session, role);
  const ownerOptions = await loadOwnerOptions(role);
  return {
    role,
    persistence: listed.persistence,
    items: listed.items,
    message: listed.message,
    canUpload,
    canArchive,
    uploadEnabled: listed.persistence === "READY" && canUpload,
    categories: ACADEMIC_DOCUMENT_CATEGORIES.map((value) => ({
      value,
      label: ACADEMIC_DOCUMENT_CATEGORY_LABELS[value],
    })),
    selfOwner,
    ownerOptions,
  };
}
