import "server-only";

import { isLocalDemoPreviewEnabled } from "@/lib/academic/local-demo";
import {
  buildMarksDemoEligibleAssessments,
  MARKS_DEMO_FIXTURES,
  type MarksHubSheetRow,
} from "@/lib/academic/marks-demo-fixtures";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { isAssessmentRecordId } from "@/lib/academic/assessment-ui";
import type { MarksWorkspaceRole } from "@/lib/academic/marks-ui";
import type {
  MarksCorrectionSummary,
  MarksEligibleAssessmentRow,
  MarksRosterEditRow,
  MarksWorkspaceAssessment,
} from "@/lib/academic/marks-ui";
import type { SessionUser } from "@/server/authz/require-user";
import {
  getMarksWorkspaceAssessment,
  getStudentPublishedResult,
  listEligibleMarksAssessments,
  listMarksCorrections,
  listMarksReportSheetRows,
  listStudentPublishedResults,
  loadMarksRoster,
  type StudentPublishedResult,
} from "@/server/services/academic-marks/service";
import {
  MARKS_REPORT_KINDS,
  marksReportRowsToCsv,
  summarizeMarksClass,
  type MarksClassSummary,
  type MarksReportKind,
  type MarksReportSheetRow,
} from "@/lib/academic/marks-reports";

function safeMessage(error: unknown, fallback: string) {
  return isAppError(error) ? error.safeMessage : fallback;
}

function toHubSheetRows(rows: MarksReportSheetRow[]): MarksHubSheetRow[] {
  return rows.map((row) => ({
    id: `${row.assessmentId}:${row.studentProfileId}`,
    studentName: row.studentName,
    registerNumber: row.registerNumber,
    programmeLabel: row.programmeLabel?.trim() || "—",
    programmeCode: row.programmeCode?.trim() || undefined,
    sectionLabel: row.sectionLabel,
    subjectLabel: row.subjectLabel,
    assessmentTitle: row.assessmentTitle,
    assessmentType: row.assessmentType,
    assessmentId: row.assessmentId,
    facultyLabel: "—",
    marksObtained: row.marksObtained,
    maximumMarks: row.maximumMarks,
    entryStatus: row.entryStatus,
    isDemo: false,
  }));
}

export type MarksListPageData = {
  configured: boolean;
  loadError: string | null;
  items: MarksEligibleAssessmentRow[];
  sheetRows: MarksHubSheetRow[];
  demoPreview: boolean;
  /** Live query failed; local preview is shown and is not a successful fetch. */
  liveLoadNotice: string | null;
  role: MarksWorkspaceRole;
};

export async function loadMarksListPage(
  _session: SessionUser,
  role: MarksWorkspaceRole,
): Promise<MarksListPageData> {
  const data: MarksListPageData = {
    configured: isPublicSupabaseConfigured(),
    loadError: null,
    items: [],
    sheetRows: [],
    demoPreview: false,
    liveLoadNotice: null,
    role,
  };

  if (data.configured) {
    try {
      // Hub first paint: eligible assessments only. Sheet rows (up to 5k nested embeds)
      // load via soft JSON after paint — see /api/academics/marks/hub/page.
      data.items = await listEligibleMarksAssessments();
      data.sheetRows = [];
    } catch (error) {
      const message = safeMessage(error, "Marks assessments could not be loaded.");
      if (!isLocalDemoPreviewEnabled()) {
        data.loadError = message;
      } else {
        data.liveLoadNotice = message;
      }
    }
  }

  if (!data.loadError && data.items.length === 0 && isLocalDemoPreviewEnabled()) {
    data.sheetRows = MARKS_DEMO_FIXTURES;
    data.items = buildMarksDemoEligibleAssessments();
    data.demoPreview = true;
    data.configured = true;
  }

  return data;
}

/** Soft-loaded marks hub sheet (nested embeds) — keep off the RSC critical path. */
export async function loadMarksHubSheetRows(options?: {
  assessmentId?: string;
}): Promise<{ sheetRows: MarksHubSheetRow[]; loadError: string | null }> {
  try {
    const sheetRows = await listMarksReportSheetRows({
      assessmentId: options?.assessmentId,
    });
    return { sheetRows: toHubSheetRows(sheetRows), loadError: null };
  } catch (error) {
    return {
      sheetRows: [],
      loadError: safeMessage(error, "Marks sheet rows could not be loaded."),
    };
  }
}

export type MarksDetailPageData = {
  configured: boolean;
  loadError: string | null;
  role: MarksWorkspaceRole;
  assessment: MarksWorkspaceAssessment | null;
  roster: MarksRosterEditRow[];
  materialized: boolean;
  corrections: MarksCorrectionSummary[];
};

export async function loadMarksDetailPage(
  _session: SessionUser,
  role: MarksWorkspaceRole,
  assessmentId: string,
): Promise<MarksDetailPageData> {
  const data: MarksDetailPageData = {
    configured: isPublicSupabaseConfigured(),
    loadError: null,
    role,
    assessment: null,
    roster: [],
    materialized: false,
    corrections: [],
  };
  if (!data.configured) return data;
  if (!isAssessmentRecordId(assessmentId)) {
    data.loadError = "This assessment could not be found.";
    return data;
  }
  try {
    data.assessment = await getMarksWorkspaceAssessment(assessmentId);
    const [roster, corrections] = await Promise.all([
      loadMarksRoster(data.assessment),
      listMarksCorrections(assessmentId),
    ]);
    data.roster = roster.roster;
    data.materialized = roster.materialized;
    data.corrections = corrections;
  } catch (error) {
    data.loadError = safeMessage(error, "Marks workspace could not be loaded.");
  }
  return data;
}

export type StudentResultsListPageData = {
  configured: boolean;
  loadError: string | null;
  items: StudentPublishedResult[];
};

export async function loadStudentResultsListPage(
  _session: SessionUser,
): Promise<StudentResultsListPageData> {
  const data: StudentResultsListPageData = {
    configured: isPublicSupabaseConfigured(),
    loadError: null,
    items: [],
  };
  if (!data.configured) return data;
  try {
    data.items = await listStudentPublishedResults();
  } catch (error) {
    data.loadError = safeMessage(error, "Published results could not be loaded.");
  }
  return data;
}

export type StudentResultDetailPageData = {
  configured: boolean;
  loadError: string | null;
  item: StudentPublishedResult | null;
};

export async function loadStudentResultDetailPage(
  _session: SessionUser,
  assessmentId: string,
): Promise<StudentResultDetailPageData> {
  const data: StudentResultDetailPageData = {
    configured: isPublicSupabaseConfigured(),
    loadError: null,
    item: null,
  };
  if (!data.configured) return data;
  if (!isAssessmentRecordId(assessmentId)) {
    data.loadError = "This result could not be found.";
    return data;
  }
  try {
    data.item = await getStudentPublishedResult(assessmentId);
    if (!data.item) {
      data.loadError = "This published result is not available.";
    }
  } catch (error) {
    data.loadError = safeMessage(error, "Published result could not be loaded.");
  }
  return data;
}

function first(params: Record<string, string | string[] | undefined>, key: string) {
  const value = params[key];
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

export type MarksReportsPageData = {
  configured: boolean;
  loadError: string | null;
  role: MarksWorkspaceRole;
  kind: MarksReportKind;
  assessmentId: string | null;
  assessments: MarksEligibleAssessmentRow[];
  rows: MarksReportSheetRow[];
  summary: MarksClassSummary;
  csv: string;
};

export async function loadMarksReportsPage(
  _session: SessionUser,
  role: MarksWorkspaceRole,
  searchParams: Record<string, string | string[] | undefined>,
): Promise<MarksReportsPageData> {
  const kindRaw = first(searchParams, "kind");
  const kind = (MARKS_REPORT_KINDS as readonly string[]).includes(kindRaw)
    ? (kindRaw as MarksReportKind)
    : "mark_sheet";
  const assessmentIdRaw = first(searchParams, "assessmentId");
  const assessmentId = isAssessmentRecordId(assessmentIdRaw) ? assessmentIdRaw : null;

  const data: MarksReportsPageData = {
    configured: isPublicSupabaseConfigured(),
    loadError: null,
    role,
    kind,
    assessmentId,
    assessments: [],
    rows: [],
    summary: summarizeMarksClass([]),
    csv: marksReportRowsToCsv([]),
  };
  if (!data.configured) return data;

  try {
    const [assessments, sheetRows] = await Promise.all([
      listEligibleMarksAssessments(),
      listMarksReportSheetRows({
        assessmentId: assessmentId ?? undefined,
      }),
    ]);
    data.assessments = assessments;
    data.rows =
      kind === "student_wise"
        ? [...sheetRows].sort(
            (a, b) =>
              a.studentName.localeCompare(b.studentName) ||
              a.assessmentTitle.localeCompare(b.assessmentTitle),
          )
        : sheetRows;
    data.summary = summarizeMarksClass(data.rows);
    data.csv = marksReportRowsToCsv(data.rows);
  } catch (error) {
    data.loadError = safeMessage(error, "Marks reports could not be loaded.");
  }
  return data;
}
