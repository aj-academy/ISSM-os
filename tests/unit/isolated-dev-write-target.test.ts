import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ISOLATED_DEV_PROJECT_REF,
  PRODUCTION_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
  isolatedDevDatabaseWriteAllowed,
  projectRefsInConnectionTarget,
} from "../../scripts/lib/isolated-dev-write-target.mjs";

const devApi = `https://${ISOLATED_DEV_PROJECT_REF}.supabase.co`;
const devPooler = `postgresql://postgres.${ISOLATED_DEV_PROJECT_REF}:secret-token@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres`;
const productionApi = `https://${PRODUCTION_PROJECT_REF}.supabase.co`;
const productionPooler = `postgresql://postgres.${PRODUCTION_PROJECT_REF}:secret-token@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres`;
const barePooler = "postgresql://postgres:secret-token@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres";

describe("isolated DEV database write guard", () => {
  it("accepts only the verified isolated DEV project across API and pooler URLs", () => {
    expect(projectRefsInConnectionTarget(devPooler).has(ISOLATED_DEV_PROJECT_REF)).toBe(true);
    expect(() =>
      assertIsolatedDevDatabaseWrite({
        verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
        targets: [devApi, devPooler],
      }),
    ).not.toThrow();
    expect(isolatedDevDatabaseWriteAllowed([devApi])).toBe(true);
  });

  it("fails closed for production, a bare pooler, a conflict, and an unverified identity", () => {
    expect(() =>
      assertIsolatedDevDatabaseWrite({
        verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
        targets: [productionApi],
      }),
    ).toThrow(/production project/);
    expect(() =>
      assertIsolatedDevDatabaseWrite({
        verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
        targets: [productionPooler],
      }),
    ).toThrow(/production project/);
    expect(() =>
      assertIsolatedDevDatabaseWrite({
        verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
        targets: [barePooler],
      }),
    ).toThrow(/unverifiable/);
    expect(() =>
      assertIsolatedDevDatabaseWrite({
        verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
        targets: [`${devApi} ${productionApi}`],
      }),
    ).toThrow(/production project/);
    expect(() =>
      assertIsolatedDevDatabaseWrite({
        verifiedProjectRef: "DEV",
        targets: [devApi],
      }),
    ).toThrow(/not the isolated DEV project/);
    expect(() =>
      assertIsolatedDevDatabaseWrite({
        verifiedProjectRef: PRODUCTION_PROJECT_REF,
        targets: [devApi],
      }),
    ).toThrow(/not the isolated DEV project/);
    expect(isolatedDevDatabaseWriteAllowed([productionApi, devPooler])).toBe(false);
    expect(isolatedDevDatabaseWriteAllowed([])).toBe(false);
  });

  it("does not include the connection string in the refusal", () => {
    const password = "super-secret-db-password";
    let message = "";
    try {
      assertIsolatedDevDatabaseWrite({
        verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
        targets: [`postgresql://postgres.${PRODUCTION_PROJECT_REF}:${password}@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres`],
      });
    } catch (error) {
      message = error instanceof Error ? error.message : "";
    }
    expect(message).toMatch(/production project/);
    expect(message).not.toContain(password);
    expect(message).not.toContain("postgresql://");
  });

  it("places the isolated DEV guard before every reviewed writer opens a client", () => {
    const writers = [
      "scripts/apply-remote-migrations.mjs",
      // audit-auth-identities.mjs follows main's hardcoded project-ref check,
      // covered by auth.login-safe-messages.test.ts after the main merge.
      "scripts/academics-final-closure-faculty-map.mjs",
      "scripts/academics-final-closure-inspect.mjs",
      "scripts/academics-final-closure-status.mjs",
      "scripts/academics-final-closure-verify.mjs",
      "scripts/academics-final-closure-inventory.mjs",
      "scripts/academics-final-closure-role-smoke.mjs",
      "scripts/academics-final-closure-seed-demo.mjs",
      "scripts/_e4-demo-scope.mjs",
      "scripts/admissions-encrypt-integration-secrets.mjs",
      "scripts/check-secret-auth.mjs",
      "scripts/check-signin.mjs",
      "scripts/verify-remote-tables.mjs",
      "scripts/provision-dev-identities.mjs",
      "scripts/provision-must-campus-qa.mjs",
      "scripts/provision-admissions-uat-identities.mjs",
      "scripts/repair-dev-auth-identity.mjs",
      "scripts/reset-compromised-dev-identities.mjs",
      "scripts/seed-admissions-uat-data.mjs",
      "scripts/seed-placement-demo-data.mjs",
      "scripts/seed-academics-client-review-demo.mjs",
      "tests/helpers/live-supabase.ts",
      "tests/integration/gsa.live.test.ts",
      "tests/integration/admissions.attribution-live.test.ts",
      "tests/integration/admissions.r3-r4-discussions-live.test.ts",
      "playwright.config.ts",
      "playwright.table-ux.config.ts",
    ];
    for (const file of writers) {
      const source = readFileSync(path.resolve(process.cwd(), file), "utf8");
      // After merging main, writers may use isolated-dev, production-identity,
      // or SQL-writer guards. Any one must appear before a network client opens.
      const guardAt = Math.min(
        ...[
          "assertIsolatedDevDatabaseWrite",
          "refuseProductionIdentityWrite",
          "resolveSqlTarget",
        ]
          .map((marker) => source.indexOf(marker))
          .filter((index) => index >= 0),
      );
      const openAt = Math.min(
        ...["createClient(", "database/query", "new Client("]
          .map((marker) => source.indexOf(marker))
          .filter((index) => index >= 0),
      );
      expect(guardAt, file).toBeGreaterThanOrEqual(0);
      if (Number.isFinite(openAt)) {
        expect(guardAt, file).toBeLessThan(openAt);
      }
    }
  });
});
