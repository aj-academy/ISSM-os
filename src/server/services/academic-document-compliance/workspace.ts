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
  emptyDocumentsPageData,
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
  // The tracker is the Documents home. The personal file library is a separate query
  // (owner lists plus document rows) and is loaded only when that tab is open.
  const repositoryPromise: Promise<DocumentsPageData> =
    input.tab === "repository"
      ? loadDocumentsListPage(input.session, input.role, documentsQuery, input.listBasePath)
      : Promise.resolve(emptyDocumentsPageData(input.role, input.listBasePath, documentsQuery));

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

  let repository = emptyDocumentsPageData(input.role, input.listBasePath, documentsQuery);

  try {
    const ready = persistence === "READY";
    const tabList = !ready
      ? Promise.resolve(null)
      : showRequirementsTab && input.tab === "requirements"
        ? listAcademicDocumentRequirements(input.role, input.requirementsQuery)
        : canViewTracker && input.tab === "tracker"
          ? listAcademicDocumentComplianceTracker(input.role, input.trackerQuery)
          : canReview && input.tab === "queue"
            ? listAcademicDocumentVerificationQueue(input.role, input.queueQuery)
            : Promise.resolve(null);
    const [campuses, academicOptions, listed, loadedRepository] = await Promise.all([
      ready ? listActiveCampuses().catch(() => []) : Promise.resolve([]),
      ready && showRequirementsTab ? listAcademicSelectOptions().catch(() => null) : Promise.resolve(null),
      tabList,
      repositoryPromise,
    ]);
    repository = loadedRepository;
    if (ready) {
      options = {
        campuses: campuses.map((row) => ({ id: row.id, label: `${row.code} — ${row.name}` })),
        programmes: academicOptions?.programmes ?? [],
        academicYears: academicOptions?.academicYears ?? [],
        batches: academicOptions?.batches ?? [],
        semesters: academicOptions?.semesters ?? [],
        sections: academicOptions?.sections ?? [],
      };

      if (listed && "items" in listed && input.tab === "requirements") {
        requirementsItems = listed.items as AcademicDocumentRequirement[];
        requirementsTotal = listed.total;
        persistence = listed.persistence;
      }
      if (listed && input.tab === "tracker") {
        trackerItems = listed.items as AcademicComplianceTrackerRow[];
        trackerTotal = listed.total;
        persistence = listed.persistence;
      }
      if (listed && input.tab === "queue") {
        queueItems = listed.items as AcademicComplianceQueueRow[];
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
  const repositoryPromise = loadDocumentsListPage(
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

  const checklistPromise = listStudentComplianceChecklist(
    "STUDENT",
    input.session.user.id,
    input.checklistQuery,
  ).then(
    (listed) => ({ ok: true as const, listed }),
    (error: unknown) => ({ ok: false as const, error }),
  );

  const [repository, checklist] = await Promise.all([repositoryPromise, checklistPromise]);
  if (checklist.ok) {
    items = checklist.listed.items;
    total = checklist.listed.total;
    persistence = checklist.listed.persistence;
    message = checklist.listed.message;
  } else {
    const error = checklist.error;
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
