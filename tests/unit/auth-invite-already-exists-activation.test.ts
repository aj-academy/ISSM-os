/**
 * Deterministic mocks for the already_exists → never_activated REUSED race.
 * Never calls real Supabase Auth or sends email.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  inviteUserByEmail,
  getUserById,
  listUsers,
  usersById,
  usersByEmail,
} = vi.hoisted(() => ({
  inviteUserByEmail: vi.fn(),
  getUserById: vi.fn(),
  listUsers: vi.fn(),
  usersById: new Map<string, { id: string }>(),
  usersByEmail: new Map<string, { id: string; email: string; institution_id: string }>(),
}));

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
  createServiceRoleClient: () => ({
    auth: {
      admin: {
        inviteUserByEmail,
        getUserById,
        listUsers,
      },
    },
    from: (table: string) => {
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
            const row = usersById.get(state.idEq) ?? null;
            return { data: row, error: null };
          }
          return { data: null, error: null };
        },
        then: undefined as undefined,
      };

      // findAppUserByEmail awaits the builder directly (no maybeSingle).
      Object.assign(api, {
        then(
          onFulfilled?: ((value: { data: unknown; error: null }) => unknown) | null,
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
      });

      return api;
    },
  }),
}));

import { ensureAuthAppUser } from "@/server/services/user-provisioning/provision";
import { AppError } from "@/lib/errors/app-error";

const INSTITUTION = "inst-1";
const EMAIL = "orphan@issm.test";
const ORPHAN_ID = "auth-orphan-1";
const ACTIVATED_ID = "auth-activated-1";

/** public.users row present for waitForAppUser only — not discoverable by email on first pass. */
function seedAppUserById(id: string) {
  usersById.set(id, { id });
}

beforeEach(() => {
  inviteUserByEmail.mockReset();
  getUserById.mockReset();
  listUsers.mockReset();
  usersById.clear();
  usersByEmail.clear();
});

describe("already_exists activation gate", () => {
  it("reuses an already-activated Auth user recovered via already_exists", async () => {
    seedAppUserById(ACTIVATED_ID);
    inviteUserByEmail.mockResolvedValue({
      data: { user: null },
      error: { message: "User already registered", code: "email_exists", status: 422 },
    });
    getUserById.mockResolvedValue({
      data: { user: { id: ACTIVATED_ID, last_sign_in_at: "2026-01-01T00:00:00Z" } },
      error: null,
    });
    // Initial Auth scan misses; recovery scan after already_exists finds the id.
    listUsers
      .mockResolvedValueOnce({ data: { users: [] }, error: null })
      .mockResolvedValueOnce({
        data: { users: [{ id: ACTIVATED_ID, email: EMAIL }] },
        error: null,
      });

    const identity = await ensureAuthAppUser({
      email: EMAIL,
      fullName: "Activated Staff",
      institutionId: INSTITUTION,
      inviteRedirectModule: "ADMISSIONS",
    });

    expect(identity).toMatchObject({
      id: ACTIVATED_ID,
      delivery: "REUSED",
      reused: true,
      provisioned: false,
    });
    expect(inviteUserByEmail).toHaveBeenCalledTimes(1);
  });

  it("does not REUSE a never-activated Auth user after lookup miss + already_exists", async () => {
    seedAppUserById(ORPHAN_ID);
    inviteUserByEmail
      .mockResolvedValueOnce({
        data: { user: null },
        error: { message: "User already registered", code: "email_exists", status: 422 },
      })
      .mockResolvedValueOnce({
        data: { user: { id: ORPHAN_ID } },
        error: null,
      });
    getUserById.mockResolvedValue({
      data: { user: { id: ORPHAN_ID, last_sign_in_at: null } },
      error: null,
    });
    listUsers
      .mockResolvedValueOnce({ data: { users: [] }, error: null })
      .mockResolvedValueOnce({
        data: { users: [{ id: ORPHAN_ID, email: EMAIL }] },
        error: null,
      });

    const identity = await ensureAuthAppUser({
      email: EMAIL,
      fullName: "Orphan Staff",
      institutionId: INSTITUTION,
      inviteRedirectModule: "ADMISSIONS",
    });

    expect(identity.delivery).toBe("INVITE_SENT");
    expect(identity.id).toBe(ORPHAN_ID);
    expect(identity.delivery).not.toBe("REUSED");
    expect(inviteUserByEmail).toHaveBeenCalledTimes(2);
  });

  it("fails closed when never-activated already_exists resend hits SMTP/rate-limit", async () => {
    seedAppUserById(ORPHAN_ID);
    inviteUserByEmail
      .mockResolvedValueOnce({
        data: { user: null },
        error: { message: "User already registered", status: 422 },
      })
      .mockResolvedValueOnce({
        data: { user: null },
        error: { code: "over_email_send_rate_limit", status: 429, message: "rate limit" },
      });
    getUserById.mockResolvedValue({
      data: { user: { id: ORPHAN_ID, last_sign_in_at: null } },
      error: null,
    });
    listUsers
      .mockResolvedValueOnce({ data: { users: [] }, error: null })
      .mockResolvedValueOnce({
        data: { users: [{ id: ORPHAN_ID, email: EMAIL }] },
        error: null,
      });

    await expect(
      ensureAuthAppUser({
        email: EMAIL,
        fullName: "Orphan Staff",
        institutionId: INSTITUTION,
      }),
    ).rejects.toMatchObject({
      code: "INTERNAL_ERROR",
      fieldErrors: expect.objectContaining({
        failureCode: "INVITE_EMAIL_DELIVERY_FAILED",
      }),
    });
  });

  it("fails closed when activation state is unknown after already_exists and resend fails", async () => {
    seedAppUserById(ORPHAN_ID);
    inviteUserByEmail
      .mockResolvedValueOnce({
        data: { user: null },
        error: { message: "already registered", status: 422 },
      })
      .mockResolvedValueOnce({
        data: { user: null },
        error: { message: "unexpected auth admin failure" },
      });
    getUserById.mockResolvedValue({ data: { user: null }, error: { code: "not_found" } });
    listUsers
      .mockResolvedValueOnce({ data: { users: [] }, error: null })
      .mockResolvedValueOnce({
        data: { users: [{ id: ORPHAN_ID, email: EMAIL }] },
        error: null,
      });

    try {
      await ensureAuthAppUser({
        email: EMAIL,
        fullName: "Unknown Staff",
        institutionId: INSTITUTION,
      });
      expect.unreachable("expected fail-closed provision error");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).fieldErrors?.failureCode).toBe("INVITE_PROVISION_FAILED");
      expect(JSON.stringify(error)).not.toMatch(/secret|password|sbp_|smtp_pass/i);
    }
  });

  it("does not return an identity for unexpected provider failures on initial invite", async () => {
    listUsers.mockResolvedValue({ data: { users: [] }, error: null });
    inviteUserByEmail.mockResolvedValue({
      data: { user: null },
      error: { message: "unexpected auth admin failure" },
    });

    await expect(
      ensureAuthAppUser({
        email: "new@issm.test",
        fullName: "New Staff",
        institutionId: INSTITUTION,
      }),
    ).rejects.toMatchObject({
      fieldErrors: expect.objectContaining({ failureCode: "INVITE_PROVISION_FAILED" }),
    });
  });

  it("preserves early public.users reuse for legitimate same-institution staff", async () => {
    usersById.set(ACTIVATED_ID, { id: ACTIVATED_ID });
    usersByEmail.set(EMAIL, {
      id: ACTIVATED_ID,
      email: EMAIL,
      institution_id: INSTITUTION,
    });

    const identity = await ensureAuthAppUser({
      email: EMAIL,
      fullName: "Existing Staff",
      institutionId: INSTITUTION,
    });

    expect(identity).toMatchObject({
      id: ACTIVATED_ID,
      delivery: "REUSED",
      reused: true,
    });
    expect(inviteUserByEmail).not.toHaveBeenCalled();
  });
});
