import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  PROVISION_MANIFEST_TEST_EMAILS,
  SEED_SCRIPT_TEST_EMAILS,
  buildEvidenceBasedClassificationPlan,
  extractMigration8TargetTables,
} from "@/lib/identity/classification-plan";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("evidence-based REAL/TEST classification plan", () => {
  it("promotes only verified manifest or seed accounts to TEST and preserves UNKNOWN for others", () => {
    const plan = buildEvidenceBasedClassificationPlan([
      {
        id: "u1",
        email: PROVISION_MANIFEST_TEST_EMAILS[0]!,
        status: "ACTIVE",
        dataClass: "UNKNOWN",
        globalRoles: ["GLOBAL_SUPER_ADMIN"],
      },
      {
        id: "u2",
        email: SEED_SCRIPT_TEST_EMAILS[0]!,
        status: "ACTIVE",
        dataClass: "UNKNOWN",
        globalRoles: ["STUDENT"],
      },
      {
        id: "u3",
        email: "academics-class-teacher-ui@issm.test",
        status: "ACTIVE",
        dataClass: "UNKNOWN",
        globalRoles: ["FACULTY"],
      },
      {
        id: "u4",
        email: "dean@college.edu",
        status: "ACTIVE",
        dataClass: "UNKNOWN",
        globalRoles: ["GLOBAL_SUPER_ADMIN"],
      },
      {
        id: "u5",
        email: "admissions-staff@college.edu",
        status: "ACTIVE",
        dataClass: "UNKNOWN",
        globalRoles: [],
      },
    ]);

    expect(plan[0]).toMatchObject({
      targetClass: "TEST",
      evidence: "PROVISION_MANIFEST",
      category: "TEST_PROVISION_MANIFEST",
    });
    expect(plan[1]).toMatchObject({
      targetClass: "TEST",
      evidence: "SEED_SCRIPT",
      category: "TEST_SEED_SCRIPT",
    });
    expect(plan[2]).toMatchObject({
      targetClass: "UNKNOWN",
      evidence: null,
      category: "SYNTHETIC_UNMATCHED_KEEP_UNKNOWN",
    });
    expect(plan[3]).toMatchObject({
      targetClass: "REAL",
      evidence: "INSTITUTIONAL_ROSTER",
      category: "REAL_GSA_BOOTSTRAP_CANDIDATE",
    });
    expect(plan[4]).toMatchObject({
      targetClass: "UNKNOWN",
      evidence: null,
      category: "NON_SYNTHETIC_KEEP_UNKNOWN",
    });
  });

  it("extracts all 87 Migration 8 target tables and guards QA scripts fail-closed", () => {
    const m8Sql = read("supabase/migrations/20261116220000_operational_scope_guard.sql");
    expect(extractMigration8TargetTables(m8Sql)).toHaveLength(87);

    const classifyScript = read("scripts/qa/classify-qa-accounts.mjs");
    expect(classifyScript).toContain("ulfpefapjpglqrqbmgxp");
    expect(classifyScript).toContain("--confirm-qa=");
    expect(classifyScript).toContain("readOnly: true");

    const m8Script = read("scripts/qa/migration8-backfill-and-dryrun.mjs");
    expect(m8Script).toContain("ulfpefapjpglqrqbmgxp");
    expect(m8Script).toContain("REFUSED: Migration 8 apply");

    const provenanceScript = read("scripts/qa/inspect-qa-operational-provenance.mjs");
    expect(provenanceScript).toContain("PRODUCTION_PROJECT_REF");
    expect(provenanceScript).toContain("read_only: true");
    expect(provenanceScript).toContain("--execute");
    expect(provenanceScript).toContain("--apply");
    expect(provenanceScript).toContain("strictly read-only");

    const rollbackSimScript = read("scripts/qa/simulate-classification-m8-rollback.mjs");
    expect(rollbackSimScript).toContain("PRODUCTION_PROJECT_REF");
    expect(rollbackSimScript).toContain("--commit");
    expect(rollbackSimScript).toContain("--apply");
    expect(rollbackSimScript).toContain("--execute");
    expect(rollbackSimScript).toContain("ROLLBACK;");
    expect(rollbackSimScript).toContain("ROLLBACK_ONLY_REPORT:");
    expect(rollbackSimScript).toMatch(/\\bCOMMIT\\b/);
  });
});
