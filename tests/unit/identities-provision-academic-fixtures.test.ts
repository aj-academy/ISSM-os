import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildSql,
  resolveAcademicTestFixturesFlag,
} from "../../scripts/provision-dev-identities.mjs";

describe("identity provisioning academic fixture safety", () => {
  it("default provision SQL does not create Academics TEST_* programmes", () => {
    const sql = buildSql([], { withAcademicTestFixtures: false });
    expect(sql).toContain("if false then");
    expect(sql).toContain("never create/reactivate TEST_* masters");
    expect(sql).toMatch(/code = 'MBA' and status = 'ACTIVE'/);
    // The insert for TEST_PA must only sit under the disabled branch.
    expect(sql).toMatch(/if false then[\s\S]*TEST_PA[\s\S]*else/);
    expect(sql).not.toMatch(/if true then[\s\S]*insert into public\.programmes[\s\S]*TEST_PA/);
    expect(sql).not.toMatch(/insert into public\.programmes[\s\S]*'AAA'/);
    expect(sql).not.toMatch(/insert into public\.programmes[\s\S]*devtest/i);
    // UI coordinator must be cleaned off archived/TEST scopes when fixtures are off.
    expect(sql).toContain("p.code like 'TEST_%'");
    expect(sql).toContain("p.status = 'ARCHIVED'");
  });

  it("opt-in fixture flag enables Academics TEST_* programme inserts", () => {
    const sql = buildSql([], { withAcademicTestFixtures: true });
    expect(sql).toContain("if true then");
    expect(sql).toMatch(/if true then[\s\S]*insert into public\.programmes[\s\S]*TEST_PA/);
    expect(sql).toContain("TEST_PROGRAMME_A");
    expect(sql).toContain("TEST_SUBJECT_A");
    expect(sql).toContain("TEST_BATCH_A");
    expect(sql).toContain("TEST_SEMESTER_1");
    expect(sql).toContain("TEST_SECTION_A");
    // Opt-in must also reactivate previously archived TEST_* masters.
    expect(sql).toMatch(
      /update public\.programmes[\s\S]*code in \('TEST_PA', 'TEST_PB'\)[\s\S]*status = 'ACTIVE'/,
    );
  });

  it("ENV opt-in PROVISION_ACADEMIC_TEST_FIXTURES=1 enables fixtures", () => {
    expect(
      resolveAcademicTestFixturesFlag(
        { PROVISION_ACADEMIC_TEST_FIXTURES: "1" } as unknown as NodeJS.ProcessEnv,
        ["node", "script"],
      ),
    ).toBe(true);
    expect(
      resolveAcademicTestFixturesFlag(
        { PROVISION_ACADEMIC_TEST_FIXTURES: "0" } as unknown as NodeJS.ProcessEnv,
        ["node", "script"],
      ),
    ).toBe(false);
    expect(
      resolveAcademicTestFixturesFlag({} as unknown as NodeJS.ProcessEnv, ["node", "script"]),
    ).toBe(false);
  });

  it("CLI opt-in --with-academic-test-fixtures enables fixtures", () => {
    expect(
      resolveAcademicTestFixturesFlag({} as unknown as NodeJS.ProcessEnv, [
        "node",
        "script",
        "--with-academic-test-fixtures",
      ]),
    ).toBe(true);
    expect(
      resolveAcademicTestFixturesFlag({} as unknown as NodeJS.ProcessEnv, ["node", "script"]),
    ).toBe(false);
  });

  it("default SQL still provisions authentication roles and module access", () => {
    const sql = buildSql(
      [
        {
          email: "academics-admin-ui@issm.test",
          module: "ACADEMICS",
          role: "ACADEMIC_ADMIN",
        },
      ],
      { withAcademicTestFixtures: false },
    );
    expect(sql).toContain("insert into public.user_roles");
    expect(sql).toContain("insert into public.user_module_access");
    expect(sql).toContain("FACULTY_COORDINATOR");
    expect(sql).toContain("academics-coordinator-ui@issm.test");
    expect(sql).toMatch(/code = 'MBA' and status = 'ACTIVE'/);
  });

  it("source and tests do not embed identity passwords or tokens", () => {
    const script = readFileSync(
      path.resolve(process.cwd(), "scripts/provision-dev-identities.mjs"),
      "utf8",
    );
    const testSrc = readFileSync(
      path.resolve(process.cwd(), "tests/unit/identities-provision-academic-fixtures.test.ts"),
      "utf8",
    );
    expect(script).toContain("passwords=[REDACTED]");
    for (const src of [script, testSrc]) {
      expect(src).not.toMatch(/PASSWORD\s*=\s*['"][^'"]{8,}/i);
      expect(src).not.toMatch(/SUPABASE_ACCESS_TOKEN\s*=\s*['"][^'"]+/);
      expect(src).not.toMatch(/eyJ[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]+\./);
    }
  });
});
