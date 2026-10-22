import "server-only";

import type {
  ComplianceChecklistQuery,
  ComplianceQueueQuery,
  ComplianceRequirementsQuery,
  ComplianceTrackerQuery,
} from "@/lib/academic/document-compliance-query";
import { parseDocumentsListQuery } from "@/lib/academic/documents-list-query";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { listActiveCampuses } from "@/server/services/campuses/access";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";
import {
  listAcademicDocumentRequirements,
} from "@/server/services/academic-document-compliance/requirements";
import {
  listAcademicDocumentComplianceTracker,
  listAcademicDocumentVerificationQueue,
  listStudentComplianceChecklist,
} from "@/server/services/academic-document-compliance/submissions";
import {
  loadDocumentsListPage,
  type DocumentsPageData,
} from "@/server/services/academic-documents/workspace";
import type { SessionUser } from "@/server/authz/require-user";
import {
  ACADEMIC_COMPLIANCE_CATEGORY_LABELS,
  ACADEMIC_COMPLIANCE_CATEGORIES,
  canManageAcademicComplianceRequirements,
  canReviewAcademicComplianceSubmissions,
  canViewAcademicComplianceTracker,
  type AcademicComplianceChecklistItem,
  type AcademicComplianceHubTab,
  type AcademicComplianceQueueRow,
  type AcademicComplianceStudentTab,
  type AcademicComplianceTrackerRow,
  type AcademicDocumentAccessRole,
  type AcademicDocumentRequirement,
} from "@/types/academic-document-compliance";

export type ComplianceScopeOption = { id: string; label: string };

export type ComplianceHubPageData = {
  role: AcademicDocumentAccessRole;
  listBasePath: string;
  tab: AcademicComplianceHubTab;
  showRequirementsTab: boolean;
  canManageRequirements: boolean;
  canReview: boolean;
  canViewTracker: boolean;
  persistence: "READY" | "NOT_CONFIGURED";
  loadError?: string;
  repository: DocumentsPageData;
  requirements: {
    items: AcademicDocumentRequirement[];
    total: number;
    query: ComplianceRequirementsQuery;
  };
  tracker: {
    items: AcademicComplianceTrackerRow[];
    total: number;
    query: ComplianceTrackerQuery;
  };
  queue: {
    items: AcademicComplianceQueueRow[];
    total: number;
    query: ComplianceQueueQuery;
  };
  options: {
    campuses: ComplianceScopeOption[];
    programmes: ComplianceScopeOption[];
    academicYears: ComplianceScopeOption[];
    batches: Array<ComplianceScopeOption & { programmeId: string; academicYearId: string | null }>;
    semesters: Array<ComplianceScopeOption & { programmeId: string }>;
    sections: Array<
      ComplianceScopeOption & { batchId: string; semesterId: string; academicYearId: string | null }
    >;
    categories: Array<{ value: string; label: string }>;
  };
};

export type StudentCompliancePageData = {
  role: "STUDENT";
  listBasePath: string;
  tab: AcademicComplianceStudentTab;
  persistence: "READY" | "NOT_CONFIGURED";
  loadError?: string;
  message: string | null;
  checklist: {
    items: AcademicComplianceChecklistItem[];
    total: number;
    query: ComplianceChecklistQuery;
  };
  repository: DocumentsPageData;
};

export async function loadComplianceHubPage(input: {
  session: SessionUser;
  role: AcademicDocumentAccessRole;
  listBasePath: string;
  searchParams: Record<string, string | string[] | undefined>;
  tab: AcademicComplianceHubTab;
  requirementsQuery: ComplianceRequirementsQuery;
  trackerQuery: ComplianceTrackerQuery;
  queueQuery: ComplianceQueueQuery;
  showRequirementsTab: boolean;
}): Promise<ComplianceHubPageData> {
  const showRequirementsTab =
    input.showRequirementsTab && canManageAcademicComplianceRequirements(input.role);
  const canManageRequirements = canManageAcademicComplianceRequirements(input.role);
  const canReview = canReviewAcademicComplianceSubmissions(input.role);
  const canViewTracker = canViewAcademicComplianceTracker(input.role);

  const documentsQuery = parseDocumentsListQuery(input.searchParams);
  const repository = await loadDocumentsListPage(
    input.session,
    input.role,
    documentsQuery,
    input.listBasePath,
  );

  let loadError: string | undefined;
  let persistence: "READY" | "NOT_CONFIGURED" = isPublicSupabaseConfigured()
    ? "READY"
    : "NOT_CONFIGURED";

  let requirementsItems: AcademicDocumentRequirement[] = [];
  let requirementsTotal = 0;
  let trackerItems: AcademicComplianceTrackerRow[] = [];
  let trackerTotal = 0;
  let queueItems: AcademicComplianceQueueRow[] = [];
  let queueTotal = 0;

  const emptyOptions = {
    campuses: [] as ComplianceScopeOption[],
    programmes: [] as ComplianceScopeOption[],
    academicYears: [] as ComplianceScopeOption[],
    batches: [] as Array<ComplianceScopeOption & { programmeId: string; academicYearId: string | null }>,
    semesters: [] as Array<ComplianceScopeOption & { programmeId: string }>,
    sections: [] as Array<
      ComplianceScopeOption & { batchId: string; semesterId: string; academicYearId: string | null }
    >,
  };
  let options = emptyOptions;

  try {
    if (persistence === "READY") {
      const campuses = await listActiveCampuses().catch(() => []);
      const academicOptions =
        showRequirementsTab
          ? await listAcademicSelectOptions().catch(() => null)
          : null;
      options = {
        campuses: campuses.map((row) => ({ id: row.id, label: `${row.code} — ${row.name}` })),
        programmes: academicOptions?.programmes ?? [],
        academicYears: academicOptions?.academicYears ?? [],
        batches: academicOptions?.batches ?? [],
        semesters: academicOptions?.semesters ?? [],
        sections: academicOptions?.sections ?? [],
      };

      if (showRequirementsTab && input.tab === "requirements") {
        const listed = await listAcademicDocumentRequirements(input.role, input.requirementsQuery);
        requirementsItems = listed.items;
        requirementsTotal = listed.total;
        persistence = listed.persistence;
      }
      if (canViewTracker && input.tab === "tracker") {
        const listed = await listAcademicDocumentComplianceTracker(input.role, input.trackerQuery);
        trackerItems = listed.items;
        trackerTotal = listed.total;
        persistence = listed.persistence;
      }
      if (canReview && input.tab === "queue") {
        const listed = await listAcademicDocumentVerificationQueue(input.role, input.queueQuery);
        queueItems = listed.items;
        queueTotal = listed.total;
        persistence = listed.persistence;
      }
    }
  } catch (error) {
    loadError = isAppError(error)
      ? error.safeMessage
      : "Document compliance could not be loaded.";
  }

  return {
    role: input.role,
    listBasePath: input.listBasePath,
    tab: input.tab,
    showRequirementsTab,
    canManageRequirements,
    canReview,
    canViewTracker,
    persistence,
    loadError,
    repository,
    requirements: {
      items: requirementsItems,
      total: requirementsTotal,
      query: input.requirementsQuery,
    },
    tracker: {
      items: trackerItems,
      total: trackerTotal,
      query: input.trackerQuery,
    },
    queue: {
      items: queueItems,
      total: queueTotal,
      query: input.queueQuery,
    },
    options: {
      ...options,
      categories: ACADEMIC_COMPLIANCE_CATEGORIES.map((value) => ({
        value,
        label: ACADEMIC_COMPLIANCE_CATEGORY_LABELS[value],
      })),
    },
  };
}

export async function loadStudentCompliancePage(input: {
  session: SessionUser;
  listBasePath: string;
  searchParams: Record<string, string | string[] | undefined>;
  checklistQuery: ComplianceChecklistQuery;
}): Promise<StudentCompliancePageData> {
  const documentsQuery = parseDocumentsListQuery(input.searchParams);
  const repository = await loadDocumentsListPage(
    input.session,
    "STUDENT",
    documentsQuery,
    input.listBasePath,
  );

  let loadError: string | undefined;
  let message: string | null = null;
  let items: AcademicComplianceChecklistItem[] = [];
  let total = 0;
  let persistence: "READY" | "NOT_CONFIGURED" = isPublicSupabaseConfigured()
    ? "READY"
    : "NOT_CONFIGURED";

  try {
    const listed = await listStudentComplianceChecklist(
      "STUDENT",
      input.session.user.id,
      input.checklistQuery,
    );
    items = listed.items;
    total = listed.total;
    persistence = listed.persistence;
    message = listed.message;
  } catch (error) {
    if (isAppError(error)) {
      const cause =
        error.cause instanceof Error
          ? error.cause.message
          : typeof error.cause === "string"
            ? error.cause
            : null;
      loadError = cause ? `${error.safeMessage} (${cause})` : error.safeMessage;
    } else {
      loadError = "Compliance checklist could not be loaded.";
    }
  }

  return {
    role: "STUDENT",
    listBasePath: input.listBasePath,
    tab: input.checklistQuery.tab,
    persistence,
    loadError,
    message,
    checklist: {
      items,
      total,
      query: input.checklistQuery,
    },
    repository,
  };
}
