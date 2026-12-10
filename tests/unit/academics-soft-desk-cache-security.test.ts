import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";

const requireActiveUserMock = vi.hoisted(() => vi.fn());
const resolveSoftDeskAuthStampMock = vi.hoisted(() => vi.fn());
const loadActiveCampusAccessRowsForUserMock = vi.hoisted(() => vi.fn());

vi.mock("server-only", () => ({}));
vi.mock("@/server/authz/require-user", () => ({
  requireActiveUser: requireActiveUserMock,
}));
vi.mock("@/server/academics/soft-desk-auth-stamp", () => ({
  resolveSoftDeskAuthStamp: resolveSoftDeskAuthStampMock,
}));
vi.mock("@/server/services/campuses/session-campus-prefetch", () => ({
  loadActiveCampusAccessRowsForUser: loadActiveCampusAccessRowsForUserMock,
}));

import {
  SoftDeskPageCache,
  buildSoftDeskAuthKey,
  buildSoftDeskPageKey,
  clearAllSoftDeskCaches,
  parseCampusIdFromSoftDeskAuthKey,
  subscribeSoftDeskCacheClear,
  type SoftDeskAuthStamp,
} from "@/lib/academics/soft-desk-page-cache";
import { assertExpectedSoftDeskCampusScope } from "@/server/academics/assert-soft-desk-campus-scope";
import { POST as authCheckPost } from "@/app/api/academics/soft-desk/auth-check/route";
import {
  SOFT_DESK_MAX_UNVERIFIED_CACHE_MS,
  isSoftDeskAuthRevoked,
  isSoftDeskCacheWithinAuthContract,
  markSoftDeskAuthRevoked,
  markSoftDeskAuthVerified,
} from "@/lib/academics/soft-desk-auth-revalidator";
import type { SessionUser } from "@/server/authz/require-user";

function collectFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectFiles(full));
    } else if (full.endsWith(".ts") || full.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

const BASE_STAMP: SoftDeskAuthStamp = {
  userId: "user-1",
  sessionId: "sess-1",
  institutionId: "inst-1",
  campusId: "campus-alu",
  role: "MODULE_ADMIN",
  rolesSignature: "MODULE_ADMIN,ACADEMICS.MODULE_ADMIN",
  module: "ACADEMICS",
  dataClass: "TEST",
};

describe("SoftDeskPageCache security & authKey isolation", () => {
  it("produces distinct authKeys across every security dimension", () => {
    const base = buildSoftDeskAuthKey(BASE_STAMP);
    const variants: Array<[string, Partial<SoftDeskAuthStamp>]> = [
      ["userId", { userId: "user-2" }],
      ["sessionId", { sessionId: "sess-2" }],
      ["institutionId", { institutionId: "inst-2" }],
      ["campusId", { campusId: "campus-must" }],
      ["role", { role: "FACULTY_COORDINATOR" }],
      ["rolesSignature", { rolesSignature: "FACULTY" }],
      ["module", { module: "ADMISSIONS" }],
      ["dataClass", { dataClass: "REAL" }],
    ];
    for (const [label, patch] of variants) {
      const other = buildSoftDeskAuthKey({ ...BASE_STAMP, ...patch });
      expect(other, `${label} must change authKey`).not.toBe(base);
    }
  });

  it("refuses cross-key get() and set() and clears on bindAuthKey() transition", () => {
    const cache = new SoftDeskPageCache<{ id: string }>();
    const authA = buildSoftDeskAuthKey(BASE_STAMP);
    const authB = buildSoftDeskAuthKey({ ...BASE_STAMP, campusId: "campus-must" });
    const keyA = buildSoftDeskPageKey({ authKey: authA, resource: "students" }, { page: 1 });
    const keyB = buildSoftDeskPageKey({ authKey: authB, resource: "students" }, { page: 1 });

    cache.bindAuthKey(authA);
    cache.set(keyA, { rows: [{ id: "alu-1" }], total: 1 });
    // Attempting to store under a foreign authKey must be ignored.
    cache.set(keyB, { rows: [{ id: "must-1" }], total: 1 });

    expect(cache.get(keyA)?.rows).toEqual([{ id: "alu-1" }]);
    expect(cache.get(keyB)).toBeNull();

    // Switching campus/role/session/REAL-TEST clears existing entries.
    cache.bindAuthKey(authB);
    expect(cache.get(keyA)).toBeNull();
    expect(cache.get(keyB)).toBeNull();
    cache.dispose();
  });

  it("refuses stamped keys while placeholder-bound and clears all caches on clearAllSoftDeskCaches", () => {
    const cache1 = new SoftDeskPageCache<{ id: string }>();
    const cache2 = new SoftDeskPageCache<{ id: string }>();
    const authA = buildSoftDeskAuthKey(BASE_STAMP);
    const stampedKey = buildSoftDeskPageKey({ authKey: authA, resource: "faculty" }, { page: 1 });

    cache1.bindAuthKey("session");
    cache1.set(stampedKey, { rows: [{ id: "f-1" }], total: 1 });
    expect(cache1.get(stampedKey)).toBeNull();

    cache1.bindAuthKey(authA);
    cache2.bindAuthKey(authA);
    cache1.set(stampedKey, { rows: [{ id: "f-1" }], total: 1 });
    cache2.set(stampedKey, { rows: [{ id: "f-2" }], total: 1 });

    clearAllSoftDeskCaches();
    expect(cache1.get(stampedKey)).toBeNull();
    expect(cache2.get(stampedKey)).toBeNull();
    cache1.dispose();
    cache2.dispose();
  });

  it("drops stale in-flight load() results if cleared or rebound mid-flight", async () => {
    const cache = new SoftDeskPageCache<{ id: string }>();
    const authA = buildSoftDeskAuthKey(BASE_STAMP);
    const authB = buildSoftDeskAuthKey({ ...BASE_STAMP, dataClass: "REAL" });
    cache.bindAuthKey(authA);
    const keyA = buildSoftDeskPageKey({ authKey: authA, resource: "students" }, { page: 2 });

    let resolveFetch!: (value: { rows: Array<{ id: string }>; total: number }) => void;
    const pending = cache.load(
      keyA,
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );

    // Simulate sign-out or REAL/TEST/campus switch while fetch is still in flight.
    cache.bindAuthKey(authB);
    resolveFetch({ rows: [{ id: "stale-test-row" }], total: 1 });
    const result = await pending;
    expect(result).toBeNull();
    expect(cache.get(keyA)).toBeNull();
    cache.dispose();
  });

  it("eliminates all hardcoded session authKey bindings in src/components", () => {
    const files = collectFiles(path.resolve(process.cwd(), "src/components"));
    const offenders: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      if (/bindAuthKey\(\s*["']session["']\s*\)/.test(text) || /authKey:\s*["']session["']/.test(text)) {
        offenders.push(path.relative(process.cwd(), file));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("normalizes whitespace/undefined in query keys and reports isInflight accurately", async () => {
    const auth = buildSoftDeskAuthKey(BASE_STAMP);
    const k1 = buildSoftDeskPageKey({ authKey: auth, resource: "academics-students" }, { page: 1, search: "", status: "ACTIVE" });
    const k2 = buildSoftDeskPageKey({ authKey: auth, resource: "academics-students" }, { page: 1, search: "   ", status: "ACTIVE" });
    const k3 = buildSoftDeskPageKey({ authKey: auth, resource: "academics-students" }, { page: 1, search: undefined, status: "ACTIVE" });
    expect(k1).toBe(k2);
    expect(k1).toBe(k3);

    const cache = new SoftDeskPageCache<{ id: string }>();
    cache.bindAuthKey(auth);
    let resolveLoad!: (v: { rows: Array<{ id: string }>; total: number }) => void;
    const promise = cache.load(
      k1,
      () =>
        new Promise((resolve) => {
          resolveLoad = resolve;
        }),
    );
    expect(cache.isInflight(k1)).toBe(true);
    resolveLoad({ rows: [{ id: "row-1" }], total: 1 });
    await promise;
    expect(cache.isInflight(k1)).toBe(false);
    cache.dispose();
  });

  it("extracts validated campus UUIDs from stamped authKeys and fires clear subscribers", () => {
    const aluUuid = "326ac811-c9f5-40fd-a2f0-77fda284afa6";
    const key = buildSoftDeskAuthKey({ ...BASE_STAMP, campusId: aluUuid });
    expect(parseCampusIdFromSoftDeskAuthKey(key)).toBe(aluUuid);
    expect(parseCampusIdFromSoftDeskAuthKey("session")).toBeNull();
    expect(parseCampusIdFromSoftDeskAuthKey(buildSoftDeskAuthKey({ ...BASE_STAMP, campusId: `${aluUuid},other` }))).toBeNull();

    let count = 0;
    const unsub = subscribeSoftDeskCacheClear(() => {
      count += 1;
    });
    clearAllSoftDeskCaches();
    expect(count).toBe(1);
    unsub();
    clearAllSoftDeskCaches();
    expect(count).toBe(1);
  });

  it("enforces live campus membership scope across requests and GSA bypasses single-campus restriction", async () => {
    const aluUuid = "326ac811-c9f5-40fd-a2f0-77fda284afa6";
    const mustUuid = "8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

    const dualSession = {
      user: { id: "u1", institution_id: "inst-1", status: "ACTIVE" },
      roles: ["MODULE_ADMIN"],
      moduleRoles: [{ module: "ACADEMICS", role: "MODULE_ADMIN" }],
      activeCampusIds: [aluUuid],
    } as unknown as SessionUser;

    await expect(assertExpectedSoftDeskCampusScope(dualSession, aluUuid)).resolves.toBeUndefined();
    await expect(assertExpectedSoftDeskCampusScope(dualSession, mustUuid)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    const revokedAll = { ...dualSession, activeCampusIds: [] };
    await expect(assertExpectedSoftDeskCampusScope(revokedAll, aluUuid)).rejects.toBeInstanceOf(AppError);

    const gsaSession = {
      ...dualSession,
      roles: ["GLOBAL_SUPER_ADMIN"],
      activeCampusIds: [],
    } as unknown as SessionUser;
    await expect(assertExpectedSoftDeskCampusScope(gsaSession, mustUuid)).resolves.toBeUndefined();

    loadActiveCampusAccessRowsForUserMock.mockResolvedValueOnce({
      rows: [{ campus_id: aluUuid, institution_id: "inst-1" }],
      errorCode: null,
    });
    const fallbackSession = { ...dualSession, activeCampusIds: undefined };
    await expect(assertExpectedSoftDeskCampusScope(fallbackSession, mustUuid)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("returns 200 when scope matches and 403 CAMPUS_ACCESS_REVOKED when membership is revoked in another session", async () => {
    const aluUuid = "326ac811-c9f5-40fd-a2f0-77fda284afa6";
    const mustUuid = "8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    const expectedAuthKey = buildSoftDeskAuthKey({ ...BASE_STAMP, campusId: mustUuid });

    requireActiveUserMock.mockResolvedValueOnce({
      user: { id: "user-1", institution_id: "inst-1", status: "ACTIVE" },
      roles: ["MODULE_ADMIN"],
      moduleRoles: [{ module: "ACADEMICS", role: "MODULE_ADMIN" }],
      activeCampusIds: [aluUuid, mustUuid],
    });
    resolveSoftDeskAuthStampMock.mockResolvedValueOnce({
      ...BASE_STAMP,
      campusId: mustUuid,
      authKey: expectedAuthKey,
    });

    const okRes = await authCheckPost(
      new Request("http://127.0.0.1:3016/api/academics/soft-desk/auth-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedAuthKey, expectedCampusId: mustUuid }),
      }),
    );
    expect(okRes.status).toBe(200);
    await expect(okRes.json()).resolves.toMatchObject({ ok: true, campusId: mustUuid });

    // Simulate another GSA session revoking MUST (only ALU remains active).
    requireActiveUserMock.mockResolvedValueOnce({
      user: { id: "user-1", institution_id: "inst-1", status: "ACTIVE" },
      roles: ["MODULE_ADMIN"],
      moduleRoles: [{ module: "ACADEMICS", role: "MODULE_ADMIN" }],
      activeCampusIds: [aluUuid],
    });
    resolveSoftDeskAuthStampMock.mockResolvedValueOnce({
      ...BASE_STAMP,
      campusId: aluUuid,
      authKey: buildSoftDeskAuthKey({ ...BASE_STAMP, campusId: aluUuid }),
    });

    const revokedRes = await authCheckPost(
      new Request("http://127.0.0.1:3016/api/academics/soft-desk/auth-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedAuthKey, expectedCampusId: mustUuid }),
      }),
    );
    expect(revokedRes.status).toBe(403);
    await expect(revokedRes.json()).resolves.toMatchObject({
      ok: false,
      code: "CAMPUS_ACCESS_REVOKED",
    });
  });

  it("enforces the 30s unverified cache contract and permanently blocks revoked authKeys", () => {
    const key = buildSoftDeskAuthKey({
      ...BASE_STAMP,
      campusId: "44444444-4444-4444-8444-444444444444",
      sessionId: "sess-contract",
    });
    const baseNow = 1_700_000_000_000;
    expect(isSoftDeskCacheWithinAuthContract(key, baseNow)).toBe(false);

    markSoftDeskAuthVerified(key, baseNow);
    expect(isSoftDeskAuthRevoked(key)).toBe(false);
    expect(isSoftDeskCacheWithinAuthContract(key, baseNow + 10_000)).toBe(true);
    expect(isSoftDeskCacheWithinAuthContract(key, baseNow + SOFT_DESK_MAX_UNVERIFIED_CACHE_MS + 1)).toBe(false);

    markSoftDeskAuthRevoked(key);
    expect(isSoftDeskAuthRevoked(key)).toBe(true);
    expect(isSoftDeskCacheWithinAuthContract(key, baseNow + 10_000)).toBe(false);

    // Subsequent stale verify marks cannot resurrect an explicitly revoked key.
    markSoftDeskAuthVerified(key, baseNow + 15_000);
    expect(isSoftDeskCacheWithinAuthContract(key, baseNow + 15_000)).toBe(false);
  });
});
