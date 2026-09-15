import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const files = [
  "src/server/services/academic-mapping/enrolments.ts",
  "src/server/services/academic-mapping/assignments.ts",
  "src/server/services/academic-mapping/scopes.ts",
  "src/server/services/academic-mapping/pending-mapping.ts",
]
  .map((file) => readFileSync(path.resolve(process.cwd(), file), "utf8"))
  .join("\n");

describe("academic mapping audit actions", () => {
  it("writes the required Phase 5 audit names", () => {
    for (const action of [
      "ENROLMENT_CREATED",
      "STUDENT_PROGRESSED",
      "ENROLMENT_CLOSED",
      "FACULTY_ASSIGNMENT_CREATED",
      "FACULTY_ASSIGNMENT_ENDED",
      "COORDINATOR_SCOPE_ASSIGNED",
      "COORDINATOR_SCOPE_CHANGED",
      "PENDING_IMPORT_MAPPING_APPLIED",
    ]) {
      expect(files).toContain(action);
    }
  });
});
