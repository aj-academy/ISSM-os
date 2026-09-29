import "server-only";

import type {
  AcademicAssessmentService,
  AssessmentMutationResult,
  FacultyAssessmentService,
  StudentAssessmentService,
} from "@/lib/academic/assessment-service-contract";
import { EMPTY_ASSESSMENT_SUMMARY } from "@/lib/academic/assessment-ui";

const UNAVAILABLE_MESSAGE = "Assessments cannot be saved right now.";

function unavailable(): Promise<AssessmentMutationResult> {
  return Promise.resolve({ ok: false, code: "UNAVAILABLE", message: UNAVAILABLE_MESSAGE });
}

/**
 * Placeholder until the academic_assessments schema lands. Reads return no rows
 * and report UNAVAILABLE; writes never report success.
 */
const unwiredAcademicAssessmentService: AcademicAssessmentService = {
  async listAssessments(filters) {
    return {
      persistence: "UNAVAILABLE",
      items: [],
      summary: { ...EMPTY_ASSESSMENT_SUMMARY },
      total: 0,
      page: filters.page,
      pageCount: 1,
    };
  },
  async getAssessment() {
    return { persistence: "UNAVAILABLE", assessment: null };
  },
  createAssessment: unavailable,
  updateAssessmentDraft: unavailable,
  scheduleAssessment: unavailable,
  rescheduleAssessment: unavailable,
  completeAssessment: unavailable,
  cancelAssessment: unavailable,
};

export function getAcademicAssessmentService(): AcademicAssessmentService {
  return unwiredAcademicAssessmentService;
}

const unwiredFacultyAssessmentService: FacultyAssessmentService = {
  listMyAssessments: unwiredAcademicAssessmentService.listAssessments,
  getMyAssessment: unwiredAcademicAssessmentService.getAssessment,
  createAssessment: unavailable,
  updateAssessmentDraft: unavailable,
  scheduleAssessment: unavailable,
  rescheduleAssessment: unavailable,
  completeAssessment: unavailable,
};

export function getFacultyAssessmentService(): FacultyAssessmentService {
  return unwiredFacultyAssessmentService;
}

const unwiredStudentAssessmentService: StudentAssessmentService = {
  async listMyAssessments() {
    return { persistence: "UNAVAILABLE", records: [] };
  },
  async getMyAssessment() {
    return { persistence: "UNAVAILABLE", record: null };
  },
};

export function getStudentAssessmentService(): StudentAssessmentService {
  return unwiredStudentAssessmentService;
}

/** False until mutations are backed by persistence; the UI disables submit while false. */
export function isAcademicAssessmentPersistenceWired() {
  return false;
}
