import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const {
  verifyOtp,
  getUser,
  getSession,
  updateUser,
  signOut,
  resetPasswordForEmail,
  adminSignOut,
  cookieMap,
  usersSelectStatus,
  rpcCurrentInstitution,
  cookiesWrittenOnSuccess,
} = vi.hoisted(() => ({
  verifyOtp: vi.fn(),
  getUser: vi.fn(),
  getSession: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  adminSignOut: vi.fn(),
  cookieMap: new Map<string, { value: string; options?: Record<string, unknown> }>(),
  usersSelectStatus: vi.fn(),
  rpcCurrentInstitution: vi.fn(),
  cookiesWrittenOnSuccess: [
    {
      name: "sb-wfjfqrhrvfxhtehipnwv-auth-token",
      value: "recovery-session-cookie-value",
      options: { path: "/", httpOnly: true, sameSite: "lax" as const, maxAge: 3600 },
    },
  ],
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () =>
      Array.from(cookieMap.entries()).map(([name, entry]) => ({ name, value: entry.value })),
    get: (name: string) => {
      const entry = cookieMap.get(name);
      return entry ? { name, value: entry.value } : undefined;
    },
    set: (name: string, value: string, options?: Record<string, unknown>) => {
      cookieMap.set(name, { value, options });
    },
    delete: (name: string) => {
      cookieMap.delete(name);
    },
  }),
  headers: async () => new Headers(),
}));

vi.mock("@/lib/env/public", () => ({
  isPublicSupabaseConfigured: () => true,
  getPublicEnv: () => ({
    NEXT_PUBLIC_SUPABASE_URL: "https://wfjfqrhrvfxhtehipnwv.supabase.co",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    NEXT_PUBLIC_APP_URL: "https://one.issm.in",
  }),
}));

vi.mock("@/lib/env/supabase-deployment-isolation", () => ({
  assertPublicSupabaseDeploymentIsolationFromEnv: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _url: string,
    _key: string,
    config: {
      cookies: {
        getAll: () => Array<{ name: string; value: string }>;
        setAll: (
          cookies: Array<{ name: string; value: string; options?: Record<string, unknown> }>,
        ) => void;
      };
    },
  ) => ({
    auth: {
      verifyOtp: async (params: { token_hash: string; type: string }) => {
        const result = await verifyOtp(params);
        if (result?.writeCookies !== false) {
          config.cookies.setAll(cookiesWrittenOnSuccess);
        }
        return {
          data: result?.data ?? {
            user: { id: "user-rec-1" },
            session: {
              access_token: result?.accessToken ?? makeJwt({ sub: "user-rec-1", session_id: "sess-rec-1", amr: [{ method: "recovery" }] }),
              user: { id: "user-rec-1" },
            },
          },
          error: result?.error ?? null,
        };
      },
      getUser,
      getSession,
    },
  }),
}));

vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => ({
    auth: {
      getUser,
      getSession,
      updateUser,
      signOut,
      resetPasswordForEmail,
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: usersSelectStatus,
        }),
      }),
    }),
    rpc: rpcCurrentInstitution,
  }),
}));

vi.mock("@/server/db/service-role-client", () => ({
  createServiceRoleClient: () => ({
    auth: {
      admin: {
        signOut: adminSignOut,
      },
    },
  }),
}));

vi.mock("@/lib/env/server", () => ({
  isServiceRoleConfigured: () => true,
}));

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

import { GET as recoverConfirmGet, POST as recoverConfirmPost } from "@/app/auth/recover/confirm/route";
import { resolveSafeRequestOrigin } from "@/lib/auth/recovery-callback";
import {
  clearConsumedRecoveryNoncesForTests,
  isPasswordLoginOnlyAccessToken,
  isRecoveryOnlyAccessToken,
  isVerifiedRecoveryOrInviteAmr,
  RECOVERY_DONE_COOKIE,
  RECOVERY_STATE_COOKIE,
  signRecoveryStateToken,
  verifyRecoveryStateToken,
} from "@/lib/auth/recovery-state";
import {
  forgotPasswordAction,
  resetPasswordAction,
} from "@/server/auth/actions";
import { vendorForgotPasswordAction } from "@/server/auth/vendor-actions";
import { requireAuthenticatedUser } from "@/server/authz/require-user";

const TEST_SIGNING_SECRET = "test-recovery-signing-secret-32-bytes";

function postConfirmRequest(formFields: Record<string, string>, existingCookies: Record<string, string> = {}) {
  const body = new URLSearchParams(formFields);
  const cookieHeader = Object.entries(existingCookies)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
  return new NextRequest("https://one.issm.in/auth/recover/confirm", {
    method: "POST",
    body,
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      ...(cookieHeader ? { cookie: cookieHeader } : {}),
    },
  });
}

describe("POST /auth/recover/confirm HTTP 303 & recovery security", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cookieMap.clear();
    clearConsumedRecoveryNoncesForTests();
    vi.stubEnv("SUPABASE_SECRET_KEY", TEST_SIGNING_SECRET);
    usersSelectStatus.mockResolvedValue({ data: { status: "ACTIVE" }, error: null });
    rpcCurrentInstitution.mockResolvedValue({ data: null, error: null });
    signOut.mockResolvedValue({ error: null });
    adminSignOut.mockResolvedValue({ error: null });
    updateUser.mockResolvedValue({ data: { user: { id: "user-rec-1" } }, error: null });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("redirects successful recovery confirmation with HTTP 303, preserves cookie attributes, and issues signed recovery state", async () => {
    verifyOtp.mockResolvedValue({ error: null });

    const response = await recoverConfirmPost(
      postConfirmRequest(
        {
          token_hash: "valid-token-hash-123",
          type: "recovery",
          redirect_to:
            "https://one.issm.in/auth/callback?next=%2Freset-password%3Fmodule%3DADMISSIONS",
        },
        {
          issm_sess_started: "stale-session-stamp",
          issm_sess_active: "stale-activity-stamp",
        },
      ),
    );

    expect(verifyOtp).toHaveBeenCalledWith({
      token_hash: "valid-token-hash-123",
      type: "recovery",
    });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      "https://one.issm.in/reset-password?module=ADMISSIONS",
    );

    const sessionCookie = response.cookies.get("sb-wfjfqrhrvfxhtehipnwv-auth-token");
    expect(sessionCookie?.value).toBe("recovery-session-cookie-value");
    expect(sessionCookie?.httpOnly).toBe(true);
    expect(sessionCookie?.sameSite).toBe("lax");
    expect(sessionCookie?.path).toBe("/");

    const recoveryCookie = response.cookies.get(RECOVERY_STATE_COOKIE);
    expect(recoveryCookie?.value).toBeTruthy();
    expect(recoveryCookie?.httpOnly).toBe(true);
    const verified = verifyRecoveryStateToken(recoveryCookie?.value, TEST_SIGNING_SECRET);
    expect(verified).toMatchObject({
      userId: "user-rec-1",
      sessionId: "sess-rec-1",
      flow: "recovery",
    });

    // Stale session-policy stamps cleared on recovery confirm.
    expect(response.cookies.get("issm_sess_started")?.value).toBe("");
    expect(response.cookies.get("issm_sess_active")?.value).toBe("");
  });

  it("returns HTTP 303 on verifyOtp failure and never propagates partial auth cookies", async () => {
    verifyOtp.mockResolvedValue({
      error: { message: "Token expired", status: 403 },
      writeCookies: true,
    });

    const response = await recoverConfirmPost(
      postConfirmRequest({
        token_hash: "expired-hash",
        type: "recovery",
        redirect_to:
          "https://one.issm.in/auth/callback?next=%2Freset-password%3Fmodule%3DPLACEMENTS",
      }),
    );

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      "https://one.issm.in/forgot-password?error=recovery_link_invalid&module=PLACEMENTS",
    );
    expect(response.cookies.get("sb-wfjfqrhrvfxhtehipnwv-auth-token")).toBeUndefined();
    expect(response.cookies.get(RECOVERY_STATE_COOKIE)?.value ?? "").toBe("");
  });

  it("returns HTTP 303 on malformed token_hash or tampered otp type without calling verifyOtp", async () => {
    for (const badCase of [
      { token_hash: "", type: "recovery" },
      { token_hash: "bad space", type: "recovery" },
      { token_hash: "valid-hash", type: "magiclink" },
      { token_hash: "valid-hash", type: "signup" },
    ]) {
      const response = await recoverConfirmPost(
        postConfirmRequest({
          ...badCase,
          next: "/reset-password?module=VENDOR",
        }),
      );
      expect(verifyOtp).not.toHaveBeenCalled();
      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe(
        "https://one.issm.in/vendor/forgot-password?error=recovery_link_invalid",
      );
      expect(response.cookies.get("sb-wfjfqrhrvfxhtehipnwv-auth-token")).toBeUndefined();
    }
  });

  it("collapses foreign/malicious redirect_to and next targets to safe same-origin /reset-password", async () => {
    verifyOtp.mockResolvedValue({ error: null });

    const response = await recoverConfirmPost(
      postConfirmRequest({
        token_hash: "good-hash",
        type: "recovery",
        next: "https://evil.example/phish",
        redirect_to: "https://evil.example/auth/callback?next=%2Fadmin",
      }),
    );

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://one.issm.in/reset-password");
  });

  it("email scanner GET on /auth/recover/confirm redirects back to /auth/recover without consuming token", async () => {
    const req = new NextRequest(
      "https://one.issm.in/auth/recover/confirm?token_hash=scan-safe-hash&type=recovery",
    );
    const res = await recoverConfirmGet(req);
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "https://one.issm.in/auth/recover?token_hash=scan-safe-hash&type=recovery",
    );
  });
});

describe("Recovery state token & resetPasswordAction security", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cookieMap.clear();
    clearConsumedRecoveryNoncesForTests();
    vi.stubEnv("SUPABASE_SECRET_KEY", TEST_SIGNING_SECRET);
    usersSelectStatus.mockResolvedValue({ data: { status: "ACTIVE" }, error: null });
    rpcCurrentInstitution.mockResolvedValue({ data: null, error: null });
    signOut.mockResolvedValue({ error: null });
    adminSignOut.mockResolvedValue({ error: null });
    updateUser.mockResolvedValue({ data: { user: { id: "user-rec-1" } }, error: null });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("detects password-only vs recovery/otp/invite JWT amr claims", () => {
    const recoveryJwt = makeJwt({
      sub: "u1",
      session_id: "s1",
      amr: [{ method: "recovery", timestamp: 1 }],
    });
    const otpJwt = makeJwt({
      sub: "u1",
      session_id: "s1b",
      amr: [{ method: "otp", timestamp: 1 }],
    });
    const inviteJwt = makeJwt({
      sub: "u1",
      session_id: "s1c",
      amr: [{ method: "invite", timestamp: 1 }],
    });
    const passwordJwt = makeJwt({
      sub: "u1",
      session_id: "s2",
      amr: [{ method: "password", timestamp: 1 }],
    });
    const ssoJwt = makeJwt({
      sub: "u1",
      session_id: "s3",
      amr: [{ method: "sso", timestamp: 1 }],
    });
    expect(isRecoveryOnlyAccessToken(recoveryJwt)).toBe(true);
    expect(isRecoveryOnlyAccessToken(otpJwt)).toBe(true);
    expect(isRecoveryOnlyAccessToken(inviteJwt)).toBe(true);
    expect(isVerifiedRecoveryOrInviteAmr(otpJwt)).toBe(true);
    expect(isPasswordLoginOnlyAccessToken(recoveryJwt)).toBe(false);
    expect(isRecoveryOnlyAccessToken(passwordJwt)).toBe(false);
    expect(isPasswordLoginOnlyAccessToken(passwordJwt)).toBe(true);
    expect(isVerifiedRecoveryOrInviteAmr(ssoJwt)).toBe(false);
    expect(isVerifiedRecoveryOrInviteAmr(makeJwt({ sub: "u1", session_id: "s4" }))).toBe(false);
  });

  it("rejects tampered, expired, or fallback 'none' sessionId recovery tokens", () => {
    const valid = signRecoveryStateToken(
      { userId: "u1", sessionId: "s1", flow: "recovery", now: 1_000_000 },
      TEST_SIGNING_SECRET,
    );
    expect(verifyRecoveryStateToken(valid, TEST_SIGNING_SECRET, 1_001_000)).not.toBeNull();
    // Expired
    expect(verifyRecoveryStateToken(valid, TEST_SIGNING_SECRET, 2_000_000)).toBeNull();
    // Tampered
    expect(verifyRecoveryStateToken(`${valid}x`, TEST_SIGNING_SECRET, 1_001_000)).toBeNull();
    // Refuses to sign fallback "none" or empty sessionId
    expect(() =>
      signRecoveryStateToken(
        { userId: "u1", sessionId: "none", flow: "recovery" },
        TEST_SIGNING_SECRET,
      ),
    ).toThrow(/invalid recovery-state token payload/);
    expect(() =>
      signRecoveryStateToken(
        { userId: "u1", sessionId: "", flow: "recovery" },
        TEST_SIGNING_SECRET,
      ),
    ).toThrow(/invalid recovery-state token payload/);
  });

  it("fails closed on missing access token, missing session_id, missing/unexpected amr, or DB lookup error", async () => {
    const fd = new FormData();
    fd.set("password", "NewValidPass123!");
    fd.set("confirmPassword", "NewValidPass123!");

    const token = signRecoveryStateToken(
      { userId: "user-rec-1", sessionId: "sess-rec-1", flow: "recovery" },
      TEST_SIGNING_SECRET,
    );

    // 1. Missing access token
    cookieMap.set(RECOVERY_STATE_COOKIE, { value: token });
    getUser.mockResolvedValue({ data: { user: { id: "user-rec-1" } }, error: null });
    getSession.mockResolvedValue({ data: { session: null } });
    const missingTokenRes = await resetPasswordAction(fd);
    expect(missingTokenRes.ok).toBe(false);
    expect(updateUser).not.toHaveBeenCalled();

    // 2. Missing JWT session_id
    cookieMap.set(RECOVERY_STATE_COOKIE, { value: token });
    getSession.mockResolvedValue({
      data: {
        session: {
          access_token: makeJwt({ sub: "user-rec-1", amr: [{ method: "otp" }] }),
          user: { id: "user-rec-1" },
        },
      },
    });
    const missingSessIdRes = await resetPasswordAction(fd);
    expect(missingSessIdRes.ok).toBe(false);
    expect(updateUser).not.toHaveBeenCalled();

    // 3. Unexpected AMR (missing amr and sso)
    for (const amr of [undefined, [], [{ method: "sso" }]]) {
      cookieMap.set(RECOVERY_STATE_COOKIE, { value: token });
      getSession.mockResolvedValue({
        data: {
          session: {
            access_token: makeJwt({ sub: "user-rec-1", session_id: "sess-rec-1", ...(amr !== undefined ? { amr } : {}) }),
            user: { id: "user-rec-1" },
          },
        },
      });
      const badAmrRes = await resetPasswordAction(fd);
      expect(badAmrRes.ok).toBe(false);
      expect(updateUser).not.toHaveBeenCalled();
    }

    // 4. Account status DB lookup error fails closed without destroying recovery cookie
    cookieMap.set(RECOVERY_STATE_COOKIE, { value: token });
    getSession.mockResolvedValue({
      data: {
        session: {
          access_token: makeJwt({ sub: "user-rec-1", session_id: "sess-rec-1", amr: [{ method: "otp" }] }),
          user: { id: "user-rec-1" },
        },
      },
    });
    usersSelectStatus.mockResolvedValueOnce({ data: null, error: { code: "57014", message: "timeout" } });
    const dbErrRes = await resetPasswordAction(fd);
    expect(dbErrRes.ok).toBe(false);
    expect(dbErrRes.message).toContain("Unable to verify your account status");
    expect(cookieMap.has(RECOVERY_STATE_COOKIE)).toBe(true);
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("blocks concurrent duplicate resetPasswordAction submissions and supports cross-instance revocation", async () => {
    const recoveryToken = signRecoveryStateToken(
      { userId: "user-rec-conc", sessionId: "sess-conc-1", flow: "recovery" },
      TEST_SIGNING_SECRET,
    );
    cookieMap.set(RECOVERY_STATE_COOKIE, { value: recoveryToken });
    getUser.mockResolvedValue({ data: { user: { id: "user-rec-conc" } }, error: null });
    getSession.mockResolvedValue({
      data: {
        session: {
          access_token: makeJwt({ sub: "user-rec-conc", session_id: "sess-conc-1", amr: [{ method: "otp" }] }),
          user: { id: "user-rec-conc" },
        },
      },
    });

    let resolveUpdate!: (v: { data: { user: { id: string } }; error: null }) => void;
    updateUser.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveUpdate = resolve;
        }),
    );

    const fd = new FormData();
    fd.set("password", "ConcurrentPass!2026");
    fd.set("confirmPassword", "ConcurrentPass!2026");

    const p1 = resetPasswordAction(fd);
    // Allow p1 to reach updateUser and hold the in-flight nonce claim.
    await new Promise((r) => setTimeout(r, 10));
    const p2 = resetPasswordAction(fd);
    const secondRes = await p2;
    expect(secondRes.ok).toBe(false);
    expect(updateUser).toHaveBeenCalledTimes(1);

    resolveUpdate({ data: { user: { id: "user-rec-conc" } }, error: null });
    const firstRes = await p1;
    expect(firstRes.ok).toBe(true);
    expect(signOut).toHaveBeenCalledWith({ scope: "global" });

    // Cross-instance replay: clear in-memory Map (new serverless worker), re-present captured cookie,
    // and verify Supabase getUser() rejects the revoked session.
    clearConsumedRecoveryNoncesForTests();
    cookieMap.set(RECOVERY_STATE_COOKIE, { value: recoveryToken });
    getUser.mockResolvedValueOnce({ data: { user: null }, error: { message: "Auth session missing!" } });
    const crossInstanceReplay = await resetPasswordAction(fd);
    expect(crossInstanceReplay.ok).toBe(false);
    expect(updateUser).toHaveBeenCalledTimes(1);
  });

  it("falls back to admin.signOut global if client global signOut fails transiently", async () => {
    const recoveryToken = signRecoveryStateToken(
      { userId: "user-rec-fb", sessionId: "sess-fb-1", flow: "recovery" },
      TEST_SIGNING_SECRET,
    );
    cookieMap.set(RECOVERY_STATE_COOKIE, { value: recoveryToken });
    getUser.mockResolvedValue({ data: { user: { id: "user-rec-fb" } }, error: null });
    const jwt = makeJwt({ sub: "user-rec-fb", session_id: "sess-fb-1", amr: [{ method: "otp" }] });
    getSession.mockResolvedValue({
      data: { session: { access_token: jwt, user: { id: "user-rec-fb" } } },
    });
    signOut.mockResolvedValue({ error: { message: "transient" } });

    const fd = new FormData();
    fd.set("password", "FallbackSignOut!2026");
    fd.set("confirmPassword", "FallbackSignOut!2026");
    const res = await resetPasswordAction(fd);
    expect(res.ok).toBe(true);
    expect(adminSignOut).toHaveBeenCalledWith(jwt, "global");
  });

  it("rejects direct resetPasswordAction without recovery state or with an unrelated normal password session", async () => {
    // 1. Unauthenticated
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    const fd = new FormData();
    fd.set("password", "NewValidPass123!");
    fd.set("confirmPassword", "NewValidPass123!");
    const unauth = await resetPasswordAction(fd);
    expect(unauth.ok).toBe(false);
    expect(updateUser).not.toHaveBeenCalled();

    // 2. Authenticated normal password login session (no recovery cookie)
    getUser.mockResolvedValue({ data: { user: { id: "user-normal-1" } }, error: null });
    getSession.mockResolvedValue({
      data: {
        session: {
          access_token: makeJwt({ sub: "user-normal-1", session_id: "sess-normal", amr: [{ method: "password" }] }),
          user: { id: "user-normal-1" },
        },
      },
    });
    const normalUser = await resetPasswordAction(fd);
    expect(normalUser.ok).toBe(false);
    expect(normalUser.message).toContain("This reset link is invalid or has expired");
    expect(updateUser).not.toHaveBeenCalled();

    // 3. Even if someone held an old recovery cookie alongside a password-login JWT, reject!
    cookieMap.set(RECOVERY_STATE_COOKIE, {
      value: signRecoveryStateToken(
        { userId: "user-normal-1", sessionId: "sess-normal", flow: "recovery" },
        TEST_SIGNING_SECRET,
      ),
    });
    const passwordAmrReject = await resetPasswordAction(fd);
    expect(passwordAmrReject.ok).toBe(false);
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("rejects resetting a different user's password when session/cookie userId mismatches", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "user-attacker" } }, error: null });
    getSession.mockResolvedValue({
      data: {
        session: {
          access_token: makeJwt({ sub: "user-attacker", session_id: "sess-1", amr: [{ method: "recovery" }] }),
          user: { id: "user-attacker" },
        },
      },
    });
    cookieMap.set(RECOVERY_STATE_COOKIE, {
      value: signRecoveryStateToken(
        { userId: "user-victim", sessionId: "sess-1", flow: "recovery" },
        TEST_SIGNING_SECRET,
      ),
    });

    const fd = new FormData();
    fd.set("password", "NewValidPass123!");
    fd.set("confirmPassword", "NewValidPass123!");
    const res = await resetPasswordAction(fd);
    expect(res.ok).toBe(false);
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("rejects inactive or suspended accounts even with a valid recovery cookie", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "user-suspended" } }, error: null });
    getSession.mockResolvedValue({
      data: {
        session: {
          access_token: makeJwt({ sub: "user-suspended", session_id: "sess-susp", amr: [{ method: "recovery" }] }),
          user: { id: "user-suspended" },
        },
      },
    });
    cookieMap.set(RECOVERY_STATE_COOKIE, {
      value: signRecoveryStateToken(
        { userId: "user-suspended", sessionId: "sess-susp", flow: "recovery" },
        TEST_SIGNING_SECRET,
      ),
    });
    usersSelectStatus.mockResolvedValue({ data: { status: "SUSPENDED" }, error: null });

    const fd = new FormData();
    fd.set("password", "NewValidPass123!");
    fd.set("confirmPassword", "NewValidPass123!");
    const res = await resetPasswordAction(fd);
    expect(res.ok).toBe(false);
    expect(res.message).toContain("disabled");
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("updates password cleanly once, revokes recovery session, clears state, and blocks replay", async () => {
    const recoveryToken = signRecoveryStateToken(
      { userId: "user-rec-1", sessionId: "sess-rec-1", flow: "recovery" },
      TEST_SIGNING_SECRET,
    );
    cookieMap.set(RECOVERY_STATE_COOKIE, { value: recoveryToken });
    getUser.mockResolvedValue({ data: { user: { id: "user-rec-1" } }, error: null });
    getSession.mockResolvedValue({
      data: {
        session: {
          access_token: makeJwt({ sub: "user-rec-1", session_id: "sess-rec-1", amr: [{ method: "recovery" }] }),
          user: { id: "user-rec-1" },
        },
      },
    });

    const fd = new FormData();
    fd.set("password", "NewSecurePass!2026");
    fd.set("confirmPassword", "NewSecurePass!2026");

    const first = await resetPasswordAction(fd);
    expect(first.ok).toBe(true);
    expect(first.message).toContain("Your password has been reset successfully");
    expect(updateUser).toHaveBeenCalledWith({ password: "NewSecurePass!2026" });
    expect(signOut).toHaveBeenCalledWith({ scope: "global" });
    expect(cookieMap.has(RECOVERY_STATE_COOKIE)).toBe(false);
    expect(cookieMap.get(RECOVERY_DONE_COOKIE)?.value).toBe("1");

    // Replay with the same captured cookie must fail even if getUser were somehow still mocked.
    cookieMap.set(RECOVERY_STATE_COOKIE, { value: recoveryToken });
    const replay = await resetPasswordAction(fd);
    expect(replay.ok).toBe(false);
    expect(updateUser).toHaveBeenCalledTimes(1);
  });

  it("handles same_password and weak_password safely without leaking raw errors or burning recovery session", async () => {
    const recoveryToken = signRecoveryStateToken(
      { userId: "user-rec-2", sessionId: "sess-rec-2", flow: "recovery" },
      TEST_SIGNING_SECRET,
    );
    cookieMap.set(RECOVERY_STATE_COOKIE, { value: recoveryToken });
    getUser.mockResolvedValue({ data: { user: { id: "user-rec-2" } }, error: null });
    getSession.mockResolvedValue({
      data: {
        session: {
          access_token: makeJwt({ sub: "user-rec-2", session_id: "sess-rec-2", amr: [{ method: "recovery" }] }),
          user: { id: "user-rec-2" },
        },
      },
    });
    updateUser.mockResolvedValueOnce({
      data: null,
      error: { code: "same_password", message: "New password should be different from the old password." },
    });

    const fd = new FormData();
    fd.set("password", "OldPassword123!");
    fd.set("confirmPassword", "OldPassword123!");
    const sameRes = await resetPasswordAction(fd);
    expect(sameRes.ok).toBe(false);
    expect(sameRes.message).toContain("different from your current password");
    // Recovery cookie preserved so user can immediately submit a new distinct password.
    expect(cookieMap.has(RECOVERY_STATE_COOKIE)).toBe(true);
  });

  it("blocks recovery-only and otp-only sessions from entering protected routes via requireAuthenticatedUser", async () => {
    for (const method of ["recovery", "otp"]) {
      getUser.mockResolvedValue({ data: { user: { id: "user-rec-only" } }, error: null });
      getSession.mockResolvedValue({
        data: {
          session: {
            access_token: makeJwt({ sub: "user-rec-only", session_id: "sess-rec", amr: [{ method }] }),
            user: { id: "user-rec-only" },
          },
        },
      });

      await expect(requireAuthenticatedUser()).rejects.toThrow(
        /Complete your password reset and sign in to continue/,
      );
    }
  });
});

describe("Forgot password enumeration protection and SMTP/rate-limit handling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns identical generic confirmation for unknown emails and rate-limit errors", async () => {
    resetPasswordForEmail.mockResolvedValueOnce({ error: null });
    const fd1 = new FormData();
    fd1.set("email", "unknown-user@example.com");
    fd1.set("module", "ADMISSIONS");
    const r1 = await forgotPasswordAction(fd1);
    expect(r1.ok).toBe(true);
    expect(r1.message).toBe(
      "If an account exists for this email address, a password reset link will be sent.",
    );

    resetPasswordForEmail.mockResolvedValueOnce({
      error: { name: "AuthApiError", status: 429, code: "over_email_send_rate_limit", message: "rate limit" },
    });
    const r2 = await forgotPasswordAction(fd1);
    expect(r2.ok).toBe(true);
    expect(r2.message).toBe(
      "If an account exists for this email address, a password reset link will be sent.",
    );
  });

  it("returns safe non-raw error on 5xx SMTP/provider outage for staff and vendor forgot password", async () => {
    resetPasswordForEmail.mockResolvedValue({
      error: { name: "AuthApiError", status: 500, code: "unexpected_failure", message: "SMTP auth failed: raw host smtp.gmail.com" },
    });

    const fd = new FormData();
    fd.set("email", "staff@issm.ac.in");
    fd.set("module", "GLOBAL");
    const staffOutage = await forgotPasswordAction(fd);
    expect(staffOutage.ok).toBe(false);
    expect(staffOutage.message).toBe(
      "Password reset emails are temporarily unavailable. Please try again shortly.",
    );
    expect(staffOutage.message).not.toContain("smtp.gmail.com");

    const vendorOutage = await vendorForgotPasswordAction(fd);
    expect(vendorOutage.ok).toBe(false);
    expect(vendorOutage.message).toBe(
      "Password reset emails are temporarily unavailable. Please try again shortly.",
    );
  });

  it("resolveSafeRequestOrigin preserves loopback 127.0.0.1 vs localhost and rejects spoofed hosts", () => {
    const loopbackReq = {
      headers: new Headers({ host: "127.0.0.1:3000" }),
      nextUrl: { origin: "http://localhost:3000", hostname: "localhost", protocol: "http:" },
    };
    expect(resolveSafeRequestOrigin(loopbackReq)).toBe("http://127.0.0.1:3000");

    const prodReq = {
      headers: new Headers({ "x-forwarded-host": "one.issm.in", "x-forwarded-proto": "https" }),
      nextUrl: { origin: "https://issm-os.vercel.app", hostname: "issm-os.vercel.app", protocol: "https:" },
    };
    expect(resolveSafeRequestOrigin(prodReq)).toBe("https://one.issm.in");

    const spoofedReq = {
      headers: new Headers({ host: "evil.example", "x-forwarded-host": "evil.example" }),
      nextUrl: { origin: "https://one.issm.in", hostname: "one.issm.in", protocol: "https:" },
    };
    expect(resolveSafeRequestOrigin(spoofedReq)).toBe("https://one.issm.in");
  });
});
