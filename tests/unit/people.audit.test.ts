import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const files = [
  "src/server/services/student-management/students.ts",
  "src/server/services/faculty-management/faculty.ts",
  "src/server/services/imports/jobs.ts",
  "src/server/services/imports/confirm.ts",
].map((file) => readFileSync(path.resolve(process.cwd(), file), "utf8")).join("\n");

describe("people and import audit actions", () => {
  it("writes the required audit action names", () => {
    for (const action of [
      "STUDENT_CREATED",
      "STUDENT_UPDATED",
      "STUDENT_STATUS_CHANGED",
      "FACULTY_CREATED",
      "FACULTY_UPDATED",
      "FACULTY_STATUS_CHANGED",
      "IMPORT_CREATED",
      "IMPORT_CONFIRMED",
      "IMPORT_COMPLETED",
      "IMPORT_FAILED",
      "USER_ROLE_ASSIGNED",
      "USER_STATUS_CHANGED",
    ]) {
      expect(files).toContain(action);
    }
  });

  it("references import job IDs rather than dumping spreadsheet rows into audit", () => {
    expect(files).toContain('entityType: "IMPORT_JOB"');
    expect(files).toContain("entityId: job.id");
    expect(files).toContain("entityId: jobId");
    expect(files).not.toMatch(/action: "IMPORT_CREATED"[\s\S]{0,400}raw_payload/);
    expect(files).not.toMatch(/action: "IMPORT_COMPLETED"[\s\S]{0,400}raw_payload/);
  });
});
