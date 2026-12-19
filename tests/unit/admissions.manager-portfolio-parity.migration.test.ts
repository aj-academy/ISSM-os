import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261208180000_admissions_manager_portfolio_parity.sql",
);
const rollback = read(
  "scripts/qa/rollback-20261208180000_admissions_manager_portfolio_parity.sql",
);
const allowlist = read("scripts/production-migration-allowlist.txt");

describe("admissions manager portfolio parity migration", () => {
  it("expands portfolio admin to ADMISSIONS_MANAGER without rewriting prior migrations", () => {
    expect(migration).toContain("is_admissions_portfolio_admin");
    expect(migration).toContain("'ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER'");
    expect(migration).toContain("is_admissions_unassigned_lead_viewer");
    expect(migration).toContain("is_admissions_unassigned_application_viewer");
    expect(migration).not.toContain("DROP POLICY");
    expect(migration).not.toContain("DROP TABLE");
  });

  it("ships a rollback that restores Admin-only portfolio admin", () => {
    expect(rollback).toContain("m.role_code = 'ADMISSIONS_ADMIN'");
    expect(rollback).not.toContain("'ADMISSIONS_MANAGER'");
  });

  it("is production-allowlisted for controlled apply-one", () => {
    expect(allowlist).toContain("20261208180000_admissions_manager_portfolio_parity.sql");
  });
});
