import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Static authorization contract: company-map mutation stays GSA-only.
 * Mutating unauthorized DB writes are covered by disposable local FK tests,
 * not shared QA writes.
 */
describe("HR vendor company map authorization contract", () => {
  const service = readFileSync(
    path.resolve(process.cwd(), "src/server/services/hr/attendance.ts"),
    "utf8",
  );
  const actions = readFileSync(
    path.resolve(process.cwd(), "src/server/actions/hr-attendance.ts"),
    "utf8",
  );
  const page = readFileSync(
    path.resolve(process.cwd(), "src/app/(protected)/super-admin/hr/page.tsx"),
    "utf8",
  );

  it("approve path requires Global Super Admin and campus institution match", () => {
    expect(service).toMatch(/export async function approveHrVendorCompanyMap/);
    expect(service).toMatch(/requireGlobalSuperAdmin\(\)/);
    expect(service).toMatch(/\.eq\("institution_id", institutionId\)/);
    expect(service).toMatch(/Selected campus was not found for this institution/);
    expect(service).toMatch(/Explicit confirmation is required/);
  });

  it("server action exposes approve only through GSA service", () => {
    expect(actions).toMatch(/approveHrVendorCompanyMapAction/);
    expect(actions).toMatch(/approveHrVendorCompanyMap\(/);
  });

  it("HR page is behind Global Super Admin route guard", () => {
    expect(page).toMatch(/guardGlobalSuperAdminRoute/);
  });
});
