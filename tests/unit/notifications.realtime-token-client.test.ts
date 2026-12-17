import { describe, expect, it } from "vitest";
import {
  REALTIME_TOKEN_FALLBACK_TTL_MS,
  REALTIME_TOKEN_REFRESH_SKEW_MS,
  clearRealtimeTokenClientCache,
  fetchRealtimeTokenConfig,
  readJwtExpiryMs,
} from "@/lib/notifications/realtime-token-client";

function jwtWithExp(expSeconds: number) {
  const payload = Buffer.from(JSON.stringify({ exp: expSeconds })).toString("base64url");
  return `hdr.${payload}.sig`;
}

describe("realtime token client cache", () => {
  it("reads JWT exp and reuses one response until the refresh skew", async () => {
    clearRealtimeTokenClientCache();
    const now = 1_700_000_000_000;
    const expSeconds = Math.floor(now / 1000) + 3600;
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return {
        ok: true,
        json: async () => ({
          ok: true,
          realtimeUrl: "https://example.supabase.co/realtime/v1",
          apikey: "publishable",
          topic: "user:1",
          accessToken: jwtWithExp(expSeconds),
          userId: "user-1",
          institutionId: "inst-1",
        }),
      } as Response;
    };

    const first = await fetchRealtimeTokenConfig({
      userId: "user-1",
      institutionId: "inst-1",
      now,
      fetcher,
    });
    const second = await fetchRealtimeTokenConfig({
      userId: "user-1",
      institutionId: "inst-1",
      now: now + 1_000,
      fetcher,
    });
    expect(first?.accessToken).toBe(second?.accessToken);
    expect(calls).toBe(1);
    expect(readJwtExpiryMs(first!.accessToken!)).toBe(expSeconds * 1000);

    const afterSkew = await fetchRealtimeTokenConfig({
      userId: "user-1",
      institutionId: "inst-1",
      now: expSeconds * 1000 - REALTIME_TOKEN_REFRESH_SKEW_MS,
      fetcher,
    });
    expect(afterSkew?.topic).toBe("user:1");
    expect(calls).toBe(2);
    clearRealtimeTokenClientCache();
  });

  it("shares one in-flight request and drops another user's token", async () => {
    clearRealtimeTokenClientCache();
    let calls = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetcher = async () => {
      calls += 1;
      await gate;
      return {
        ok: true,
        json: async () => ({
          ok: true,
          realtimeUrl: "https://example.supabase.co/realtime/v1",
          apikey: "publishable",
          topic: "user:1",
          accessToken: "not-a-jwt",
          userId: "user-1",
          institutionId: "inst-1",
        }),
      } as Response;
    };

    const pending = Promise.all([
      fetchRealtimeTokenConfig({ userId: "user-1", institutionId: "inst-1", now: 10, fetcher }),
      fetchRealtimeTokenConfig({ userId: "user-1", institutionId: "inst-1", now: 10, fetcher }),
    ]);
    release();
    const [a, b] = await pending;
    expect(a?.topic).toBe("user:1");
    expect(b?.topic).toBe(a?.topic);
    expect(calls).toBe(1);

    const foreign = await fetchRealtimeTokenConfig({
      userId: "user-2",
      institutionId: "inst-1",
      now: 10,
      fetcher: async () =>
        ({
          ok: true,
          json: async () => ({
            ok: true,
            realtimeUrl: "https://example.supabase.co/realtime/v1",
            apikey: "publishable",
            topic: "user:1",
            accessToken: "not-a-jwt",
            userId: "user-1",
            institutionId: "inst-1",
          }),
        }) as Response,
    });
    expect(foreign).toBeNull();
    expect(REALTIME_TOKEN_FALLBACK_TTL_MS).toBeGreaterThan(0);
    clearRealtimeTokenClientCache();
  });

  it("drops a late response after logout so it cannot restore the previous session", async () => {
    clearRealtimeTokenClientCache();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const token = jwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const pending = fetchRealtimeTokenConfig({
      userId: "user-1",
      institutionId: "inst-1",
      fetcher: async () => {
        await gate;
        return {
          ok: true,
          json: async () => ({
            ok: true,
            realtimeUrl: "https://example.supabase.co/realtime/v1",
            apikey: "publishable",
            topic: "user:1",
            accessToken: token,
            userId: "user-1",
            institutionId: "inst-1",
          }),
        } as Response;
      },
    });
    clearRealtimeTokenClientCache();
    release();
    await expect(pending).resolves.toBeNull();

    let calls = 0;
    const next = await fetchRealtimeTokenConfig({
      userId: "user-1",
      institutionId: "inst-1",
      fetcher: async () => {
        calls += 1;
        return {
          ok: true,
          json: async () => ({
            ok: true,
            realtimeUrl: "https://example.supabase.co/realtime/v1",
            apikey: "publishable",
            topic: "user:2",
            accessToken: token,
            userId: "user-1",
            institutionId: "inst-1",
          }),
        } as Response;
      },
    });
    expect(next?.topic).toBe("user:2");
    expect(calls).toBe(1);
    clearRealtimeTokenClientCache();
  });
});
