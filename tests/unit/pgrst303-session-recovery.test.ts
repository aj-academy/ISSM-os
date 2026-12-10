import { beforeEach, describe, expect, it, vi } from "vitest";
import { classifySessionProbeError, requiresSessionReauth } from "@/lib/auth/session-validation";
import { AppError } from "@/lib/errors/app-error";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  refreshSession: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return { ...actual, cache: <T extends (...args: never[]) => unknown>(fn: T) => fn };
});
vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => ({
    auth: {
      getUser: mocks.getUser,
      refreshSession: mocks.refreshSession,
    },
    from: mocks.from,
    rpc: mocks.rpc,
  }),
}));
vi.mock("@/server/auth/recovery-state-cookies", () => ({
  isActiveSessionRecoveryOnly: async () => false,
}));
vi.mock("@/lib/auth/session-policy", () => ({
  isSessionPolicyEnabled: () => false,
}));
vi.mock("@/lib/logger/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { requireAuthenticatedUser } from "@/server/authz/require-user";

function chainableQuery(result: {
  data?: unknown;
  error?: unknown;
  maybeSingle?: () => Promise<{ data: unknown; error: unknown }>;
}) {
  const builder: {
    eq: (..._args: unknown[]) => typeof builder;
    maybeSingle: () => Promise<{ data: unknown; error: unknown }>;
    then: (onFulfilled: (value: unknown) => unknown) => Promise<unknown>;
  } = {
    eq: () => builder,
    maybeSingle:
      result.maybeSingle ??
      (async () => ({ data: result.data ?? null, error: result.error ?? null })),
    then: (onFulfilled) =>
      Promise.resolve({ data: result.data ?? null, error: result.error ?? null }).then(onFulfilled),
  };
  return { select: () => builder };
}

describe("PGRST303 session recovery", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    mocks.rpc.mockResolvedValue({ data: null, error: null });
  });

  it("classifies PostgREST PGRST303 as unauthenticated", () => {
    const status = classifySessionProbeError({ code: "PGRST303", message: "JWT expired" });
    expect(status).toBe("unauthenticated");
    expect(requiresSessionReauth(status)).toBe(true);
  });

  it("refreshes the session once and recovers when users lookup hits PGRST303", async () => {
    let userLookupAttempts = 0;
    mocks.from.mockImplementation((table: string) => {
      if (table === "user_roles") {
        return chainableQuery({
          data: [{ status: "ACTIVE", roles: { code: "COUNSELLOR" } }],
          error: null,
        });
      }
      if (table === "user_module_roles" || table === "user_campus_access") {
        return chainableQuery({ data: [], error: null });
      }
      if (table === "users") {
        return chainableQuery({
          maybeSingle: async () => {
            userLookupAttempts += 1;
            if (userLookupAttempts === 1) {
              return { data: null, error: { code: "PGRST303", message: "JWT expired" } };
            }
            return {
              data: {
                id: "user-1",
                institution_id: "inst-1",
                email: "user@issm.test",
                full_name: "Test User",
                phone: null,
                status: "ACTIVE",
                disabled_at: null,
                last_login_at: null,
                created_at: "2026-01-01T00:00:00Z",
                updated_at: "2026-01-01T00:00:00Z",
              },
              error: null,
            };
          },
        });
      }
      throw new Error(`Unexpected table ${table}`);
    });
    mocks.refreshSession.mockResolvedValue({ data: { session: { access_token: "new" } }, error: null });

    const session = await requireAuthenticatedUser();
    expect(mocks.refreshSession).toHaveBeenCalledOnce();
    expect(userLookupAttempts).toBe(2);
    expect(session.user.id).toBe("user-1");
  });

  it("throws UNAUTHENTICATED instead of INTERNAL_ERROR when PGRST303 refresh fails definitively", async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === "users") {
        return chainableQuery({
          maybeSingle: async () => ({
            data: null,
            error: { code: "PGRST303", message: "JWT expired" },
          }),
        });
      }
      return chainableQuery({ data: [], error: null });
    });
    mocks.refreshSession.mockResolvedValue({
      data: { session: null },
      error: { status: 400, code: "refresh_token_not_found", message: "Refresh Token Not Found" },
    });

    await expect(requireAuthenticatedUser()).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    } satisfies Partial<AppError>);
  });

  it("throws transient INTERNAL_ERROR when PGRST303 refresh hits a 504 outage", async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === "users") {
        return chainableQuery({
          maybeSingle: async () => ({
            data: null,
            error: { code: "PGRST303", message: "JWT expired" },
          }),
        });
      }
      return chainableQuery({ data: [], error: null });
    });
    mocks.refreshSession.mockResolvedValue({
      data: { session: null },
      error: { status: 504, message: "upstream timeout" },
    });

    await expect(requireAuthenticatedUser()).rejects.toMatchObject({
      code: "INTERNAL_ERROR",
    } satisfies Partial<AppError>);
  });
});
