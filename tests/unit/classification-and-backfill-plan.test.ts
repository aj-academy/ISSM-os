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

  it("extracts all 88 Migration 8 target tables and guards QA scripts fail-closed", () => {
    const m8Sql = read("supabase/migrations/20261116220000_operational_scope_guard.sql");
    const m8Tables = extractMigration8TargetTables(m8Sql);
    expect(m8Tables).toHaveLength(88);
    expect(m8Tables).toContain("admission_integration_intake_events");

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

    const cohort16Script = read("scripts/qa/classify-qa-cohort16.mjs");
    expect(cohort16Script).toContain("SUPERSEDED by scripts/qa/classify-qa-38.mjs");

    const qa38Script = read("scripts/qa/classify-qa-38.mjs");
    expect(qa38Script).toContain("PRODUCTION_PROJECT_REF");
    expect(qa38Script).toContain("--confirm-qa");
    expect(qa38Script).toContain("--snapshot");
    expect(qa38Script).toContain("--migration8");
    expect(qa38Script).toContain("--backfill");
    expect(qa38Script).toContain("testUsers: 38");
    expect(qa38Script).toContain("unknownUsers: 0");
    expect(qa38Script).toContain("realUsers: 0");
    expect(qa38Script).toContain("crossInstitutionMemberships: 0");
    expect(qa38Script).toContain("realScopeMemberships: 0");

    const sim38M8Script = read("scripts/qa/simulate-qa-38-m8-rollback.mjs");
    expect(sim38M8Script).toContain("PRODUCTION_PROJECT_REF");
    expect(sim38M8Script).toContain("--apply");
    expect(sim38M8Script).toContain("--commit");
    expect(sim38M8Script).toContain("--execute");
    expect(sim38M8Script).toContain("BEGIN;");
    expect(sim38M8Script).toContain("ROLLBACK;");
    expect(sim38M8Script).toContain("M8_TABLES.length !== 88");
    expect(sim38M8Script).toContain("LEDGER_STAMP_SQL");

    const m8Bundle = read("scripts/qa/m8-bundle.mjs");
    expect(m8Bundle).toContain("insert into supabase_migrations.schema_migrations (version, name, statements, created_by)");
    expect(m8Bundle).toContain("LEDGER_ALREADY_STAMPED");
    expect(m8Bundle).toContain("LEDGER_STAMP_INVALID");

    const applyM8Script = read("scripts/qa/apply-migration8-and-backfill.mjs");
    expect(applyM8Script).toContain("PRODUCTION_PROJECT_REF");
    expect(applyM8Script).toContain("--confirm-qa=");
    expect(applyM8Script).toContain("--snapshot=");
    expect(applyM8Script).toContain("LEDGER_STAMP_SQL");
  });
});
