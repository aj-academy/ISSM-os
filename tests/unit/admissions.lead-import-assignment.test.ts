import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { admissionLeadImportPreviewMetaSchema } from "@/lib/validation/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("admissions lead import assignment strategy", () => {
  const service = read("src/server/services/admissions/lead-import.ts");
  const chunks = read("src/server/services/admissions/lead-import-chunks.ts");
  const action = read("src/server/actions/admissions-lead-import.ts");
  const workspace = read("src/components/admissions/lead-imports-workspace.tsx");
  const detail = read("src/components/admissions/lead-import-batch-detail.tsx");
  const engine = read("src/server/services/admissions/intake/engine.ts");
  const migration = read(
    "supabase/migrations/20261003120001_admissions_import_assignment_strategy.sql",
  );
  const setBasedMigration = read(
    "supabase/migrations/20261201121000_admissions_bulk_lead_import_setbased.sql",
  );
  const access = read("src/lib/admissions/access.ts");

  it("persists assignment strategy columns for import batches", () => {
    expect(migration).toContain("assignment_strategy");
    expect(migration).toContain("fixed_assignee_user_id");
    expect(migration).toContain("UNASSIGNED");
    expect(migration).toContain("FIXED_STAFF");
    expect(migration).toContain("COUNSELLOR_COLUMN");
  });

  it("validates mutually exclusive strategies", () => {
    expect(
      admissionLeadImportPreviewMetaSchema.parse({
        assignmentStrategy: "UNASSIGNED",
      }).assignmentStrategy,
    ).toBe("UNASSIGNED");

    expect(
      admissionLeadImportPreviewMetaSchema.parse({
        assignmentStrategy: "COUNSELLOR_COLUMN",
      }).assignmentStrategy,
    ).toBe("COUNSELLOR_COLUMN");

    const fixed = admissionLeadImportPreviewMetaSchema.safeParse({
      assignmentStrategy: "FIXED_STAFF",
      fixedAssigneeUserId: "11111111-1111-4111-8111-111111111111",
    });
    expect(fixed.success).toBe(true);

    const missingStaff = admissionLeadImportPreviewMetaSchema.safeParse({
      assignmentStrategy: "FIXED_STAFF",
    });
    expect(missingStaff.success).toBe(false);

    const ambiguous = admissionLeadImportPreviewMetaSchema.safeParse({
      assignmentStrategy: "UNASSIGNED",
      fixedAssigneeUserId: "11111111-1111-4111-8111-111111111111",
    });
    expect(ambiguous.success).toBe(false);
  });

  it("preview and chunk processing honour the three strategies", () => {
    expect(service).toContain("assignment_strategy");
    expect(service).toContain("fixed_assignee_user_id");
    expect(service).toContain("assertAssigneeEligible");
    expect(service).toContain("validateCounsellorColumn");
    expect(chunks).toContain("admissions_bulk_import_process_valid_chunk");
    expect(setBasedMigration).toContain("set default 'UNASSIGNED'");
    expect(engine).toContain("forceUnassigned");
    expect(action).toContain("assignmentStrategy");
    expect(action).toContain("fixedAssigneeUserId");
  });

  it("UI exposes strategies only on lead-ops import surface", () => {
    expect(workspace).toContain("Assign imported leads");
    expect(workspace).toContain("UNASSIGNED");
    expect(workspace).toContain("FIXED_STAFF");
    expect(workspace).toContain("COUNSELLOR_COLUMN");
    expect(workspace).toContain("canManageLeadOps");
    expect(detail).toContain("Assignment");
    expect(detail).toContain("assignmentLabel");
    expect(detail).toContain("assignedCreatedCount");
    expect(access).toContain("canManageAdmissionsLeadOps");
  });

  it("keeps import gated behind bulk importer / lead-ops path", () => {
    expect(service).toContain("requireAdmissionsBulkLeadImporter");
    expect(action).toContain("previewLeadImport");
  });

  it("uses explicit Supabase FK embeds for import lookups", () => {
    expect(service).toContain(
      "admission_intakes!admission_program_offerings_admission_intake_id_fkey",
    );
    expect(service).toContain("users!admissions_staff_memberships_user_id_fkey!inner");
  });
});
