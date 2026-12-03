import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import { loginAction } from "@/server/auth/actions";
import { vendorLoginAction } from "@/server/auth/vendor-actions";

const mocks = vi.hoisted(() => ({
  resolveEmail: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
  requireUser: vi.fn(),
  clearPolicy: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env/public", () => ({ isPublicSupabaseConfigured: () => true }));
vi.mock("@/server/auth/resolve-login-email", () => ({ resolveLoginEmail: mocks.resolveEmail }));
vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => ({ auth: { signInWithPassword: mocks.signIn, signOut: mocks.signOut } }),
}));
vi.mock("@/server/authz/require-user", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/server/authz/require-user")>(),
  requireAuthenticatedUser: mocks.requireUser,
}));
vi.mock("@/server/auth/session-policy-cookies", () => ({
  resolveAuthSessionIdentity: async () => ({ userId: "test-user", sessionId: "test-session" }),
  stampSessionPolicyStart: vi.fn(),
  clearSessionPolicyCookies: mocks.clearPolicy,
}));
vi.mock("@/server/auth/recovery-state-cookies", () => ({
  clearRecoveryCookies: vi.fn(),
  clearRecoveryResetDoneCookie: vi.fn(),
}));
vi.mock("@/lib/logger/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/server/audit/write-audit", () => ({ recordAuthAuditEvent: mocks.audit }));

function credentials() {
  const form = new FormData();
  form.set("email", "qa@example.test");
  form.set("password", "synthetic-password");
  return form;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.resolveEmail.mockResolvedValue("qa@example.test");
  mocks.signIn.mockResolvedValue({ data: { session: {} }, error: null });
});

describe.each([loginAction, vendorLoginAction])("%s", (login) => {
  it.each([429, 500, 504])("reports Auth HTTP %s as a temporary service failure", async (status) => {
    mocks.signIn.mockResolvedValue({ error: { status, message: "upstream details" } });
    expect(await login(credentials())).toEqual({
      ok: false,
      message: "Sign-in is temporarily unavailable. Please try again shortly.",
    });
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.requireUser).not.toHaveBeenCalled();
  });

  it("keeps the generic credential error for a genuine rejection", async () => {
    mocks.signIn.mockResolvedValue({ error: { status: 400, code: "invalid_credentials" } });
    expect(await login(credentials())).toEqual({ ok: false, message: "Invalid email or password." });
  });

  it("keeps the issued session if workspace authorization cannot be checked", async () => {
    mocks.requireUser.mockRejectedValue(new AppError("INTERNAL_ERROR"));
    expect(await login(credentials())).toMatchObject({ ok: false, message: expect.stringContaining("workspace could not be loaded") });
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.clearPolicy).not.toHaveBeenCalled();
    expect(mocks.audit).toHaveBeenCalledExactlyOnceWith(expect.any(Object), "AUTH_LOGIN");
  });

  it("clears only the local session when authorization definitively denies access", async () => {
    mocks.requireUser.mockRejectedValue(new AppError("FORBIDDEN"));
    expect(await login(credentials())).toMatchObject({ ok: false });
    expect(mocks.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
    expect(mocks.clearPolicy).toHaveBeenCalledOnce();
  });
});
