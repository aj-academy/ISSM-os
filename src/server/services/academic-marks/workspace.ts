import "server-only";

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
  listEligibleMarksAssessments,
  listMarksCorrections,
  loadMarksRoster,
} from "@/server/services/academic-marks/service";

function safeMessage(error: unknown, fallback: string) {
  return isAppError(error) ? error.safeMessage : fallback;
}

export type MarksListPageData = {
  configured: boolean;
  loadError: string | null;
  items: MarksEligibleAssessmentRow[];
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
    role,
  };
  if (!data.configured) return data;
  try {
    data.items = await listEligibleMarksAssessments();
  } catch (error) {
    data.loadError = safeMessage(error, "Marks assessments could not be loaded.");
  }
  return data;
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
    const roster = await loadMarksRoster(data.assessment);
    data.roster = roster.roster;
    data.materialized = roster.materialized;
    data.corrections = await listMarksCorrections(assessmentId);
  } catch (error) {
    data.loadError = safeMessage(error, "Marks workspace could not be loaded.");
  }
  return data;
}
