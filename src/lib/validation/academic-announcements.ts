import {
  ACADEMIC_ANNOUNCEMENT_AUDIENCES,
  type AcademicAnnouncementCreateInput,
} from "@/types/academic-announcements";

export type AcademicAnnouncementValidationIssue = {
  field: string;
  message: string;
};

export function validateAcademicAnnouncementCreateInput(
  input: AcademicAnnouncementCreateInput,
): AcademicAnnouncementValidationIssue[] {
  const issues: AcademicAnnouncementValidationIssue[] = [];
  const title = input.title?.trim() ?? "";
  const body = input.body?.trim() ?? "";

  if (!title) {
    issues.push({ field: "title", message: "Title is required." });
  } else if (title.length > 200) {
    issues.push({ field: "title", message: "Title must be at most 200 characters." });
  }

  if (!body) {
    issues.push({ field: "body", message: "Message is required." });
  } else if (body.length > 5000) {
    issues.push({ field: "body", message: "Message must be at most 5000 characters." });
  }

  if (!(ACADEMIC_ANNOUNCEMENT_AUDIENCES as readonly string[]).includes(input.audience)) {
    issues.push({ field: "audience", message: "Audience is invalid." });
  } else if (input.audience !== "ALL_ACADEMICS" && input.audience !== "FACULTY" && input.audience !== "STUDENTS") {
    if (!input.audienceScopeId?.trim()) {
      issues.push({ field: "audienceScopeId", message: "Audience scope is required for this target." });
    }
  }

  if (input.expiresAt != null && input.expiresAt !== "") {
    const expires = Date.parse(input.expiresAt);
    if (Number.isNaN(expires)) {
      issues.push({ field: "expiresAt", message: "Expiry must be a valid timestamp." });
    }
  }

  return issues;
}
