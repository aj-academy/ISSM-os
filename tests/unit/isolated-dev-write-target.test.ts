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
});
