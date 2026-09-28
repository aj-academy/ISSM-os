import "server-only";

import {
  EMPTY_ASSESSMENT_SCOPE_OPTIONS,
  restrictAssessmentScopeOptions,
  type AssessmentScopeOptions,
} from "@/lib/academic/assessment-form";
import type { AssessmentWorkspaceRole } from "@/lib/academic/assessment-ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { loadCoordinatorScopes } from "@/server/authz/academic-access";
import { requireActiveUser } from "@/server/authz/require-user";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";

/** Read-only master options for assessment scope pickers and filters. */
export async function listAssessmentScopeOptions(
  role: AssessmentWorkspaceRole,
): Promise<AssessmentScopeOptions> {
  if (!isPublicSupabaseConfigured()) {
    return EMPTY_ASSESSMENT_SCOPE_OPTIONS;
  }
  const masters = await listAcademicSelectOptions();
  const options: AssessmentScopeOptions = {
    programmes: masters.programmes,
    batches: masters.batches,
    semesters: masters.semesters,
    sections: masters.sections,
    subjects: masters.subjects,
  };
  if (role === "ACADEMIC_ADMIN") {
    return options;
  }
  const session = await requireActiveUser();
  return restrictAssessmentScopeOptions(options, await loadCoordinatorScopes(session));
}
