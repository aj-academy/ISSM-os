import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

vi.mock("@/lib/env/server", () => ({
  isServiceRoleConfigured: () => true,
  getServerEnv: () => ({
    NEXT_PUBLIC_SUPABASE_URL: "https://wfjfqrhrvfxhtehipnwv.supabase.co",
    SUPABASE_SECRET_KEY: "sb_secret_test_only",
  }),
}));

vi.mock("@/lib/env/supabase-deployment-isolation.server", () => ({
  assertSupabaseDeploymentIsolationFromEnv: vi.fn(),
}));

import { createServiceRoleClient } from "@/server/db/service-role-client";

describe("createServiceRoleClient abortable timeout transport", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("aborts hung Auth HTTP calls when requestTimeoutMs expires while leaving default calls unbounded", async () => {
    const signals: Array<boolean> = [];
    globalThis.fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      signals.push(Boolean(init?.signal));
      return new Promise<Response>((_resolve, reject) => {
        if (!init?.signal) return;
        init.signal.addEventListener("abort", () => {
          const err = new Error(
            init.signal?.reason instanceof Error
              ? init.signal.reason.message
              : "AUTH_REQUEST_TIMEOUT",
          );
          err.name = "AbortError";
          reject(err);
        });
      });
    }) as typeof fetch;

    const timedClient = createServiceRoleClient({ requestTimeoutMs: 40 });
    const timedResult = await timedClient.auth.admin.inviteUserByEmail("timeout@issm.test", {
      redirectTo: "https://app.test/auth/callback?next=%2Freset-password",
    });
    expect(timedResult.data.user).toBeNull();
    expect(timedResult.error).toMatchObject({
      message: expect.stringContaining("AUTH_REQUEST_TIMEOUT"),
      status: 0,
    });
    expect(signals[0]).toBe(true);

    // Default staff/DB client does not inject an abort timer when requestTimeoutMs is omitted.
    globalThis.fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      signals.push(Boolean(init?.signal));
      return new Response(
        JSON.stringify({ user: { id: "22222222-2222-4222-8222-222222222222" } }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    }) as typeof fetch;

    const defaultClient = createServiceRoleClient();
    const { data, error } = await defaultClient.auth.admin.getUserById(
      "22222222-2222-4222-8222-222222222222",
    );
    expect(error).toBeNull();
    expect(data?.user?.id).toBe("22222222-2222-4222-8222-222222222222");
    expect(signals[1]).toBe(false);
  });
});
