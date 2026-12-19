import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";

type MockAppUser = {
  id: string;
  email: string;
  institution_id: string;
};

type LeaseStatus = "IN_FLIGHT" | "SENT" | "FAILED" | "AMBIGUOUS";

type MockLeaseRow = {
  institution_id: string;
  normalized_email: string;
  status: LeaseStatus;
  lease_token: string | null;
  lease_expires_at: number | null;
  cooldown_until: number | null;
  reclaimed_from: string | null;
  previous_updated_at: number | null;
  updated_at: number;
};

const {
  inviteUserByEmail,
  resetPasswordForEmail,
  getUserById,
  listUsers,
  clientOptionsLog,
  rpcCalls,
  roleUpserts,
  moduleUpserts,
  usersById,
  usersByEmail,
  leases,
  leaseState,
} = vi.hoisted(() => ({
  inviteUserByEmail: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  getUserById: vi.fn(),
  listUsers: vi.fn(),
  clientOptionsLog: [] as Array<{ requestTimeoutMs?: number } | undefined>,
  rpcCalls: [] as Array<{ fn: string; params: Record<string, unknown> }>,
  roleUpserts: [] as Array<Record<string, unknown>>,
  moduleUpserts: [] as Array<Record<string, unknown>>,
  usersById: new Map<string, MockAppUser>(),
  usersByEmail: new Map<string, MockAppUser>(),
  leases: new Map<string, MockLeaseRow>(),
  leaseState: {
    nowMs: 1_800_000_000_000,
    seq: 0,
    claimError: null as { code?: string; message?: string } | null,
    finalizeError: null as { code?: string; message?: string } | null,
  },
}));

function leaseKey(institutionId: string, normalizedEmail: string) {
  return `${institutionId}::${normalizedEmail.trim().toLowerCase()}`;
}

function handleClaimRpc(params: Record<string, unknown>) {
  if (leaseState.claimError) {
    return { data: null, error: leaseState.claimError };
  }
  const institutionId = String(params.p_institution_id);
  const normalizedEmail = String(params.p_normalized_email).trim().toLowerCase();
  const ttlSec = Number(params.p_lease_ttl_seconds ?? 90);
  const key = leaseKey(institutionId, normalizedEmail);
  const now = leaseState.nowMs;
  const existing = leases.get(key);

  const canClaim =
    !existing ||
    existing.status === "FAILED" ||
    (existing.status === "IN_FLIGHT" && (existing.lease_expires_at ?? -Infinity) <= now) ||
    ((existing.status === "SENT" || existing.status === "AMBIGUOUS") &&
      (existing.cooldown_until ?? -Infinity) <= now);

  if (canClaim) {
    leaseState.seq += 1;
    const token = `lease-token-${leaseState.seq}`;
    const expiresAt = now + ttlSec * 1000;
    const reclaimedFrom = existing
      ? existing.status === "IN_FLIGHT"
        ? "EXPIRED_IN_FLIGHT"
        : existing.status
      : null;
    const previousUpdatedAt = existing ? existing.updated_at : null;
    leases.set(key, {
      institution_id: institutionId,
      normalized_email: normalizedEmail,
      status: "IN_FLIGHT",
      lease_token: token,
      lease_expires_at: expiresAt,
      cooldown_until: existing?.cooldown_until ?? null,
      reclaimed_from: reclaimedFrom,
      previous_updated_at: previousUpdatedAt,
      updated_at: now,
    });
    return {
      data: [
        {
          outcome: "CLAIMED",
          lease_token: token,
          retry_until: new Date(expiresAt).toISOString(),
          retry_after_seconds: 0,
          reclaimed_from: reclaimedFrom,
          previous_updated_at: previousUpdatedAt
            ? new Date(previousUpdatedAt).toISOString()
            : null,
        },
      ],
      error: null,
    };
  }

  if (existing.status === "IN_FLIGHT") {
    const until = existing.lease_expires_at ?? now + 1000;
    return {
      data: [
        {
          outcome: "IN_FLIGHT",
          lease_token: null,
          retry_until: new Date(until).toISOString(),
          retry_after_seconds: Math.max(1, Math.ceil((until - now) / 1000)),
          reclaimed_from: null,
          previous_updated_at: null,
        },
      ],
      error: null,
    };
  }

  if (existing.status === "AMBIGUOUS") {
    const until = existing.cooldown_until ?? now + 1000;
    return {
      data: [
        {
          outcome: "AMBIGUOUS_HOLD",
          lease_token: null,
          retry_until: new Date(until).toISOString(),
          retry_after_seconds: Math.max(1, Math.ceil((until - now) / 1000)),
          reclaimed_from: null,
          previous_updated_at: null,
        },
      ],
      error: null,
    };
  }

  const until = existing.cooldown_until ?? now + 1000;
  return {
    data: [
      {
        outcome: "COOLDOWN_ACTIVE",
        lease_token: null,
        retry_until: new Date(until).toISOString(),
        retry_after_seconds: Math.max(1, Math.ceil((until - now) / 1000)),
        reclaimed_from: null,
        previous_updated_at: null,
      },
    ],
    error: null,
  };
}

function handleFinalizeRpc(params: Record<string, unknown>) {
  if (leaseState.finalizeError) {
    return { data: null, error: leaseState.finalizeError };
  }
  const institutionId = String(params.p_institution_id);
  const normalizedEmail = String(params.p_normalized_email).trim().toLowerCase();
  const leaseToken = String(params.p_lease_token);
  const outcome = String(params.p_outcome) as "SENT" | "FAILED" | "AMBIGUOUS";
  const cooldownSec = Number(params.p_cooldown_seconds ?? 300);
  const key = leaseKey(institutionId, normalizedEmail);
  const row = leases.get(key);
  if (!row || row.status !== "IN_FLIGHT" || row.lease_token !== leaseToken) {
    return { data: false, error: null };
  }
  const now = leaseState.nowMs;
  row.status = outcome;
  row.lease_token = null;
  row.lease_expires_at = null;
  row.reclaimed_from = null;
  row.previous_updated_at = null;
  row.updated_at = now;
  if (outcome === "SENT") {
    row.cooldown_until = now + cooldownSec * 1000;
  } else if (outcome === "AMBIGUOUS") {
    row.cooldown_until = now + Math.max(30, cooldownSec) * 1000;
  } else {
    row.cooldown_until = null;
  }
  return { data: true, error: null };
}

vi.mock("server-only", () => ({}));

vi.mock("@/lib/env/server", () => ({
  isServiceRoleConfigured: () => true,
}));

vi.mock("@/lib/env/app-url", () => ({
  authInviteRedirectTo: (moduleCode: string) =>
    `https://app.test/auth/callback?next=${encodeURIComponent(`/reset-password?module=${moduleCode}`)}`,
}));

vi.mock("@/lib/logger/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("@/server/db/service-role-client", () => ({
  createServiceRoleClient: (options?: { requestTimeoutMs?: number }) => {
    clientOptionsLog.push(options);
    return {
      rpc: async (fn: string, params: Record<string, unknown>) => {
        rpcCalls.push({ fn, params });
        if (fn === "claim_student_auth_invite_lease") {
          return handleClaimRpc(params);
        }
        if (fn === "finalize_student_auth_invite_lease") {
          return handleFinalizeRpc(params);
        }
        throw new Error(`unexpected rpc ${fn}`);
      },
      auth: {
        resetPasswordForEmail,
        admin: {
          inviteUserByEmail,
          getUserById,
          listUsers,
        },
      },
      from: (table: string) => {
        if (table === "roles") {
          let codeFilter = "";
          const api = {
            select: () => api,
            eq: (col: string, val: string) => {
              if (col === "code") codeFilter = val;
              return api;
            },
            maybeSingle: async () => ({
              data: { id: `role-${codeFilter}` },
              error: null,
            }),
          };
          return api;
        }

        if (table === "user_roles") {
          return {
            upsert: async (payload: Record<string, unknown>) => {
              roleUpserts.push(payload);
              return { error: null };
            },
          };
        }

        if (table === "user_module_access") {
          return {
            upsert: async (payload: Record<string, unknown>) => {
              moduleUpserts.push(payload);
              return { error: null };
            },
          };
        }

        if (table !== "users") {
          throw new Error(`unexpected table ${table}`);
        }

        const state: {
          eqFilters: Record<string, string>;
          idEq?: string;
          mode: "byId" | "byEmail";
        } = { eqFilters: {}, mode: "byId" };

        const api = {
          select: () => api,
          eq: (col: string, value: string) => {
            state.eqFilters[col] = value;
            if (col === "id") {
              state.idEq = value;
              state.mode = "byId";
            }
            if (col === "institution_id") state.mode = "byEmail";
            return api;
          },
          ilike: () => api,
          maybeSingle: async () => {
            if (state.mode === "byId" && state.idEq) {
              return { data: usersById.get(state.idEq) ?? null, error: null };
            }
            return { data: null, error: null };
          },
          then(
            onFulfilled?: ((value: { data: MockAppUser[]; error: null }) => unknown) | null,
            onRejected?: ((reason: unknown) => unknown) | null,
          ) {
            const institutionId = state.eqFilters.institution_id;
            const rows = [...usersByEmail.values()].filter(
              (row) => row.institution_id === institutionId,
            );
            return Promise.resolve({ data: rows, error: null }).then(
              onFulfilled ?? undefined,
              onRejected ?? undefined,
            );
          },
        };
        return api;
      },
    };
  },
}));

import {
  ensureAuthAppUser,
  provisionAuthUser,
} from "@/server/services/user-provisioning/provision";

const INSTITUTION = "inst-1";
const OTHER_INSTITUTION = "inst-2";
const ACTOR_ID = "admin-academics-1";
const EMAIL = "student@issm.test";
const USER_ID = "user-student-1";

function seedAppUser(user: MockAppUser) {
  usersById.set(user.id, user);
  usersByEmail.set(user.email, user);
}

function advanceMs(ms: number) {
  leaseState.nowMs += ms;
  vi.setSystemTime(leaseState.nowMs);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  leaseState.nowMs = 1_800_000_000_000;
  vi.setSystemTime(leaseState.nowMs);
  inviteUserByEmail.mockReset();
  resetPasswordForEmail.mockReset();
  getUserById.mockReset();
  listUsers.mockReset();
  clientOptionsLog.length = 0;
  rpcCalls.length = 0;
  roleUpserts.length = 0;
  moduleUpserts.length = 0;
  usersById.clear();
  usersByEmail.clear();
  leases.clear();
  leaseState.seq = 0;
  leaseState.claimError = null;
  leaseState.finalizeError = null;
  listUsers.mockResolvedValue({ data: { users: [] }, error: null });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("P0-B student provisioning, timeout transport & post-claim Auth reconciliation", () => {
  it("invites a brand-new student using 25s timeout transport and 90s lease TTL", async () => {
    inviteUserByEmail.mockImplementation(async () => {
      seedAppUser({ id: USER_ID, email: EMAIL, institution_id: INSTITUTION });
      return { data: { user: { id: USER_ID } }, error: null };
    });

    const result = await provisionAuthUser({
      email: EMAIL,
      fullName: "Brand New Student",
      institutionId: INSTITUTION,
      role: "STUDENT",
      actorUserId: ACTOR_ID,
    });

    expect(result).toEqual({
      id: USER_ID,
      email: EMAIL,
      reused: false,
      provisioned: true,
      delivery: "INVITE_SENT",
    });
    expect(rpcCalls[0]).toMatchObject({
      fn: "claim_student_auth_invite_lease",
      params: { p_lease_ttl_seconds: 90 },
    });
    expect(clientOptionsLog.some((opt) => opt?.requestTimeoutMs === 25_000)).toBe(true);
    expect(leases.get(leaseKey(INSTITUTION, EMAIL))?.status).toBe("SENT");
  });

  it("serializes concurrent first-time provisioning via 90s DB lease with zero duplicate invites", async () => {
    let releaseFirstInvite: (() => void) | null = null;
    inviteUserByEmail.mockImplementation(
      () =>
        new Promise((resolve) => {
          releaseFirstInvite = () => {
            seedAppUser({ id: USER_ID, email: EMAIL, institution_id: INSTITUTION });
            resolve({ data: { user: { id: USER_ID } }, error: null });
          };
        }),
    );

    const req1 = provisionAuthUser({
      email: EMAIL,
      fullName: "Concurrent New Student",
      institutionId: INSTITUTION,
      role: "STUDENT",
      actorUserId: ACTOR_ID,
    });

    await vi.waitFor(() => expect(inviteUserByEmail).toHaveBeenCalledTimes(1));

    const req2 = provisionAuthUser({
      email: "  STUDENT@ISSM.TEST ",
      fullName: "Concurrent New Student",
      institutionId: INSTITUTION,
      role: "STUDENT",
      actorUserId: ACTOR_ID,
    });

    await expect(req2).rejects.toMatchObject({
      code: "CONFLICT",
      fieldErrors: expect.objectContaining({ failureCode: "INVITE_IN_FLIGHT" }),
    });

    releaseFirstInvite!();
    expect((await req1).delivery).toBe("INVITE_SENT");
    expect(inviteUserByEmail).toHaveBeenCalledTimes(1);
  });

  it("re-reconciles authoritative Auth state inside claimed lease and avoids sending if pre-claim snapshot became stale", async () => {
    seedAppUser({ id: USER_ID, email: EMAIL, institution_id: INSTITUTION });
    const staleInvite = new Date(leaseState.nowMs - 15 * 60 * 1000).toISOString();
    const freshInvite = new Date(leaseState.nowMs - 1_000).toISOString();

    // First pre-claim read sees stale invite; post-claim authoritative read inside lease sees fresh invite from another source!
    getUserById
      .mockResolvedValueOnce({
        data: {
          user: {
            id: USER_ID,
            email: EMAIL,
            email_confirmed_at: null,
            last_sign_in_at: null,
            invited_at: staleInvite,
          },
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          user: {
            id: USER_ID,
            email: EMAIL,
            email_confirmed_at: null,
            last_sign_in_at: null,
            invited_at: freshInvite,
          },
        },
        error: null,
      });

    const result = await provisionAuthUser({
      email: EMAIL,
      fullName: "Stale Snapshot Student",
      institutionId: INSTITUTION,
      role: "STUDENT",
      actorUserId: ACTOR_ID,
    });

    expect(result.delivery).toBe("REUSED");
    expect(inviteUserByEmail).not.toHaveBeenCalled();
    expect(leases.get(leaseKey(INSTITUTION, EMAIL))?.status).toBe("SENT");
  });

  it("reconciles existing Auth user created inside claimed lease for first-time path without sending a duplicate invite", async () => {
    let seenLookupCount = 0;
    // Simulate Auth + public.users becoming visible right after lease claim is acquired.
    listUsers.mockImplementation(async () => {
      seenLookupCount += 1;
      if (seenLookupCount >= 2) {
        seedAppUser({ id: USER_ID, email: EMAIL, institution_id: INSTITUTION });
        return { data: { users: [{ id: USER_ID, email: EMAIL }] }, error: null };
      }
      return { data: { users: [] }, error: null };
    });
    getUserById.mockResolvedValue({
      data: {
        user: {
          id: USER_ID,
          email: EMAIL,
          email_confirmed_at: null,
          last_sign_in_at: null,
          invited_at: new Date(leaseState.nowMs - 5_000).toISOString(),
        },
      },
      error: null,
    });

    const result = await provisionAuthUser({
      email: EMAIL,
      fullName: "Post-Claim Reconciled New Student",
      institutionId: INSTITUTION,
      role: "STUDENT",
      actorUserId: ACTOR_ID,
    });

    expect(result).toEqual({
      id: USER_ID,
      email: EMAIL,
      reused: true,
      provisioned: false,
      delivery: "REUSED",
    });
    expect(inviteUserByEmail).not.toHaveBeenCalled();
    expect(leases.get(leaseKey(INSTITUTION, EMAIL))?.status).toBe("SENT");
  });

  it("handles Auth abort timeout as AMBIGUOUS, reconciles when Auth confirms dispatch, and blocks unresolved timer-expiry retries", async () => {
    seedAppUser({ id: USER_ID, email: EMAIL, institution_id: INSTITUTION });
    const staleInvite = new Date(leaseState.nowMs - 20 * 60 * 1000).toISOString();
    getUserById.mockResolvedValue({
      data: {
        user: {
          id: USER_ID,
          email: EMAIL,
          email_confirmed_at: null,
          last_sign_in_at: null,
          invited_at: staleInvite,
        },
      },
      error: null,
    });

    const abortErr = new Error("AUTH_REQUEST_TIMEOUT");
    abortErr.name = "AbortError";
    inviteUserByEmail.mockRejectedValueOnce(abortErr);

    await expect(
      provisionAuthUser({
        email: EMAIL,
        fullName: "Aborted Timeout Student",
        institutionId: INSTITUTION,
        role: "STUDENT",
        actorUserId: ACTOR_ID,
      }),
    ).rejects.toMatchObject({
      code: "INTERNAL_ERROR",
      fieldErrors: expect.objectContaining({ failureCode: "INVITE_EMAIL_DELIVERY_FAILED" }),
    });
    expect(leases.get(leaseKey(INSTITUTION, EMAIL))?.status).toBe("AMBIGUOUS");

    // During 90s ambiguous hold -> blocked.
    await expect(
      provisionAuthUser({
        email: EMAIL,
        fullName: "Aborted Timeout Student",
        institutionId: INSTITUTION,
        role: "STUDENT",
        actorUserId: ACTOR_ID,
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      fieldErrors: expect.objectContaining({ failureCode: "INVITE_DELIVERY_STATUS_AMBIGUOUS" }),
    });

    // Case A: 90s hold expires, Auth still has OLD invited_at -> NEVER auto-retry unresolved AMBIGUOUS!
    advanceMs(95 * 1000);
    await expect(
      provisionAuthUser({
        email: EMAIL,
        fullName: "Aborted Timeout Student",
        institutionId: INSTITUTION,
        role: "STUDENT",
        actorUserId: ACTOR_ID,
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      fieldErrors: expect.objectContaining({
        failureCode: "INVITE_DELIVERY_AMBIGUOUS_UNRESOLVED",
      }),
    });
    expect(leases.get(leaseKey(INSTITUTION, EMAIL))?.status).toBe("AMBIGUOUS");
    expect(inviteUserByEmail).toHaveBeenCalledTimes(1);

    // Case B: Hold expires again, now authoritative Auth shows invited_at updated around ambiguous claim -> resolves SENT + REUSED!
    advanceMs(95 * 1000);
    getUserById.mockResolvedValue({
      data: {
        user: {
          id: USER_ID,
          email: EMAIL,
          email_confirmed_at: null,
          last_sign_in_at: null,
          invited_at: new Date(leaseState.nowMs - 190 * 1000).toISOString(),
        },
      },
      error: null,
    });
    const resolved = await provisionAuthUser({
      email: EMAIL,
      fullName: "Aborted Timeout Student",
      institutionId: INSTITUTION,
      role: "STUDENT",
      actorUserId: ACTOR_ID,
    });
    expect(resolved.delivery).toBe("REUSED");
    expect(leases.get(leaseKey(INSTITUTION, EMAIL))?.status).toBe("SENT");
    expect(inviteUserByEmail).toHaveBeenCalledTimes(1);
  });

  it("blocks retries during lease TTL when DB finalize fails after provider success, then reconciles expired IN_FLIGHT to REUSED", async () => {
    seedAppUser({ id: USER_ID, email: EMAIL, institution_id: INSTITUTION });
    const preInvite = new Date(leaseState.nowMs - 20 * 60 * 1000).toISOString();
    const sentTimestamp = new Date(leaseState.nowMs).toISOString();

    let currentAuthInvitedAt = preInvite;
    getUserById.mockImplementation(async () => ({
      data: {
        user: {
          id: USER_ID,
          email: EMAIL,
          email_confirmed_at: null,
          last_sign_in_at: null,
          invited_at: currentAuthInvitedAt,
        },
      },
      error: null,
    }));

    leaseState.finalizeError = { code: "08006", message: "db connection lost" };
    inviteUserByEmail.mockImplementationOnce(async () => {
      currentAuthInvitedAt = sentTimestamp;
      return { data: { user: { id: USER_ID } }, error: null };
    });

    const firstRes = await provisionAuthUser({
      email: EMAIL,
      fullName: "Finalize Failed Student",
      institutionId: INSTITUTION,
      role: "STUDENT",
      actorUserId: ACTOR_ID,
    });
    expect(firstRes.delivery).toBe("INVITE_SENT");
    // Lease remained IN_FLIGHT because finalize RPC failed.
    expect(leases.get(leaseKey(INSTITUTION, EMAIL))?.status).toBe("IN_FLIGHT");

    // Advance well past 90s TTL (and even past 5m cooldown) so lease expires; DB recovery sees finalize work again.
    leaseState.finalizeError = null;
    advanceMs(6 * 60 * 1000);
    // Auth timestamp is 6m old (> 5m), yet >= previousUpdatedAt of crashed lease -> still reconciles REUSED!
    const reconciled = await provisionAuthUser({
      email: EMAIL,
      fullName: "Finalize Failed Student",
      institutionId: INSTITUTION,
      role: "STUDENT",
      actorUserId: ACTOR_ID,
    });
    expect(reconciled.delivery).toBe("REUSED");
    expect(leases.get(leaseKey(INSTITUTION, EMAIL))?.status).toBe("SENT");
    expect(inviteUserByEmail).toHaveBeenCalledTimes(1);
  });

  it("protects reclaimed lease with fencing tokens when stale worker finishes after TTL expiry", async () => {
    seedAppUser({ id: USER_ID, email: EMAIL, institution_id: INSTITUTION });
    getUserById.mockResolvedValue({
      data: {
        user: {
          id: USER_ID,
          email: EMAIL,
          email_confirmed_at: null,
          last_sign_in_at: null,
          invited_at: null,
        },
      },
      error: null,
    });

    let finishWorker1: (() => void) | null = null;
    inviteUserByEmail
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishWorker1 = () =>
              resolve({ data: { user: null }, error: { message: "late failure", status: 429 } });
          }),
      )
      .mockResolvedValueOnce({ data: { user: { id: USER_ID } }, error: null });

    const worker1 = provisionAuthUser({
      email: EMAIL,
      fullName: "Fenced Worker Student",
      institutionId: INSTITUTION,
      role: "STUDENT",
      actorUserId: ACTOR_ID,
    });
    await vi.waitFor(() => expect(inviteUserByEmail).toHaveBeenCalledTimes(1));

    // Expire 90s lease TTL so Worker 2 reclaims with a fresh lease_token.
    advanceMs(95 * 1000);
    const worker2 = await provisionAuthUser({
      email: EMAIL,
      fullName: "Fenced Worker Student",
      institutionId: INSTITUTION,
      role: "STUDENT",
      actorUserId: ACTOR_ID,
    });
    expect(worker2.delivery).toBe("INVITE_SENT");
    expect(leases.get(leaseKey(INSTITUTION, EMAIL))?.status).toBe("SENT");

    finishWorker1!();
    await expect(worker1).rejects.toBeInstanceOf(AppError);
    expect(leases.get(leaseKey(INSTITUTION, EMAIL))?.status).toBe("SENT");
  });

  it("handles confirmed-never-signed-in students via recovery and allows clean resend after 5m SENT cooldown expires", async () => {
    seedAppUser({ id: USER_ID, email: EMAIL, institution_id: INSTITUTION });
    const oldRecovery = new Date(leaseState.nowMs - 20 * 60 * 1000).toISOString();
    let currentRecoveryAt = oldRecovery;
    getUserById.mockImplementation(async () => ({
      data: {
        user: {
          id: USER_ID,
          email: EMAIL,
          email_confirmed_at: "2026-10-01T10:00:00Z",
          last_sign_in_at: null,
          recovery_sent_at: currentRecoveryAt,
        },
      },
      error: null,
    }));

    resetPasswordForEmail.mockImplementation(async () => {
      currentRecoveryAt = new Date(leaseState.nowMs).toISOString();
      return { data: {}, error: null };
    });

    const first = await provisionAuthUser({
      email: EMAIL,
      fullName: "Confirmed Student",
      institutionId: INSTITUTION,
      role: "STUDENT",
      actorUserId: ACTOR_ID,
    });
    expect(first.delivery).toBe("INVITE_SENT");
    expect(resetPasswordForEmail).toHaveBeenCalledTimes(1);

    // Retry at +6 min (> 5m SENT cooldown): must be permitted to resend once.
    advanceMs(6 * 60 * 1000);
    const second = await provisionAuthUser({
      email: EMAIL,
      fullName: "Confirmed Student",
      institutionId: INSTITUTION,
      role: "STUDENT",
      actorUserId: ACTOR_ID,
    });
    expect(second.delivery).toBe("INVITE_SENT");
    expect(resetPasswordForEmail).toHaveBeenCalledTimes(2);
  });

  it("reuses invited Auth without resend when academic activation recovery is requested", async () => {
    seedAppUser({ id: USER_ID, email: EMAIL, institution_id: INSTITUTION });
    getUserById.mockResolvedValue({
      data: {
        user: {
          id: USER_ID,
          email: EMAIL,
          email_confirmed_at: null,
          last_sign_in_at: null,
          invited_at: "2026-10-01T10:00:00Z",
        },
      },
      error: null,
    });

    const recovered = await provisionAuthUser({
      email: EMAIL,
      fullName: "Partial Activate Student",
      institutionId: INSTITUTION,
      role: "STUDENT",
      actorUserId: ACTOR_ID,
      existingUserId: USER_ID,
      reuseInvitedWithoutResend: true,
    });

    expect(recovered).toMatchObject({
      id: USER_ID,
      reused: true,
      delivery: "REUSED",
    });
    expect(inviteUserByEmail).not.toHaveBeenCalled();
    expect(resetPasswordForEmail).not.toHaveBeenCalled();
    expect(rpcCalls.filter((c) => c.fn === "claim_student_auth_invite_lease")).toHaveLength(0);
  });

  it("fails closed on definitive 429/SMTP errors and allows immediate recovery retry", async () => {
    inviteUserByEmail
      .mockResolvedValueOnce({
        data: { user: null },
        error: { code: "over_email_send_rate_limit", status: 429, message: "rate limit" },
      })
      .mockImplementationOnce(async () => {
        seedAppUser({ id: USER_ID, email: EMAIL, institution_id: INSTITUTION });
        return { data: { user: { id: USER_ID } }, error: null };
      });

    await expect(
      provisionAuthUser({
        email: EMAIL,
        fullName: "Rate Limited Student",
        institutionId: INSTITUTION,
        role: "STUDENT",
        actorUserId: ACTOR_ID,
      }),
    ).rejects.toMatchObject({
      fieldErrors: expect.objectContaining({ failureCode: "INVITE_EMAIL_DELIVERY_FAILED" }),
    });
    expect(leases.get(leaseKey(INSTITUTION, EMAIL))?.status).toBe("FAILED");

    const retry = await provisionAuthUser({
      email: EMAIL,
      fullName: "Rate Limited Student",
      institutionId: INSTITUTION,
      role: "STUDENT",
      actorUserId: ACTOR_ID,
    });
    expect(retry.delivery).toBe("INVITE_SENT");
  });

  it("fails safely when lease RPC is unavailable or Auth state is unknown/unconfirmed-with-sign-in", async () => {
    leaseState.claimError = { code: "42P01", message: "relation missing" };
    await expect(
      provisionAuthUser({
        email: EMAIL,
        fullName: "No Lease RPC",
        institutionId: INSTITUTION,
        role: "STUDENT",
        actorUserId: ACTOR_ID,
      }),
    ).rejects.toMatchObject({
      fieldErrors: expect.objectContaining({ failureCode: "INVITE_LEASE_UNAVAILABLE" }),
    });

    leaseState.claimError = null;
    seedAppUser({ id: USER_ID, email: EMAIL, institution_id: INSTITUTION });
    getUserById.mockResolvedValue({
      data: {
        user: {
          id: USER_ID,
          email: EMAIL,
          email_confirmed_at: null,
          confirmed_at: null,
          last_sign_in_at: "2026-10-02T12:00:00Z",
        },
      },
      error: null,
    });
    await expect(
      provisionAuthUser({
        email: EMAIL,
        fullName: "Inconsistent Auth",
        institutionId: INSTITUTION,
        role: "STUDENT",
        actorUserId: ACTOR_ID,
      }),
    ).rejects.toMatchObject({
      fieldErrors: expect.objectContaining({ failureCode: "AUTH_ACTIVATION_STATE_UNKNOWN" }),
    });
    expect(inviteUserByEmail).not.toHaveBeenCalled();
  });

  it("leaves existing staff, faculty, and direct ensureAuthAppUser untouched without timeout overrides or lease RPCs", async () => {
    seedAppUser({ id: "staff-1", email: "faculty@issm.test", institution_id: INSTITUTION });

    const facultyRes = await provisionAuthUser({
      email: "faculty@issm.test",
      fullName: "Existing Faculty",
      institutionId: INSTITUTION,
      role: "FACULTY",
      actorUserId: ACTOR_ID,
    });
    expect(facultyRes.delivery).toBe("REUSED");

    const staffRes = await ensureAuthAppUser({
      email: "faculty@issm.test",
      fullName: "Existing Staff",
      institutionId: INSTITUTION,
      inviteRedirectModule: "ADMISSIONS",
    });
    expect(staffRes.delivery).toBe("REUSED");

    expect(rpcCalls).toHaveLength(0);
    expect(clientOptionsLog.every((opt) => opt === undefined)).toBe(true);
  });

  it("blocks cross-institution reuse before leases or emails", async () => {
    usersById.set(USER_ID, {
      id: USER_ID,
      email: EMAIL,
      institution_id: OTHER_INSTITUTION,
    });

    await expect(
      provisionAuthUser({
        email: EMAIL,
        fullName: "Cross Inst Student",
        institutionId: INSTITUTION,
        role: "STUDENT",
        actorUserId: ACTOR_ID,
        existingUserId: USER_ID,
      }),
    ).rejects.toBeInstanceOf(AppError);

    expect(rpcCalls).toHaveLength(0);
    expect(inviteUserByEmail).not.toHaveBeenCalled();
  });
});


describe("student creation identity guard", () => {
  it("rejects a discovered existing account before dispatch or role assignment", async () => {
    seedAppUser({ id: USER_ID, email: EMAIL, institution_id: INSTITUTION });
    const validateExistingIdentity = vi.fn(async () => { throw new AppError("FORBIDDEN"); });
    await expect(provisionAuthUser({
      email: EMAIL, fullName: "Protected Account", institutionId: INSTITUTION,
      role: "STUDENT", actorUserId: ACTOR_ID, validateExistingIdentity,
    })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(validateExistingIdentity).toHaveBeenCalledWith(USER_ID);
    expect(inviteUserByEmail).not.toHaveBeenCalled();
    expect(resetPasswordForEmail).not.toHaveBeenCalled();
    expect(roleUpserts).toHaveLength(0);
    expect(moduleUpserts).toHaveLength(0);
  });
});


it("rejects a new Auth trigger row in another institution before assigning access", async () => {
  inviteUserByEmail.mockImplementation(async () => {
    seedAppUser({ id: USER_ID, email: EMAIL, institution_id: OTHER_INSTITUTION });
    return { data: { user: { id: USER_ID } }, error: null };
  });
  await expect(provisionAuthUser({
    email: EMAIL, fullName: "Wrong Institution", institutionId: INSTITUTION,
    role: "STUDENT", actorUserId: ACTOR_ID, validateExistingIdentity: async () => {},
  })).rejects.toMatchObject({ code: "CONFLICT" });
  expect(roleUpserts).toHaveLength(0);
  expect(moduleUpserts).toHaveLength(0);
});
