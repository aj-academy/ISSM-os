/**
 * /api/internal/admissions-intake-worker authentication (real route handler,
 * real isCronAuthorized, intake service mocked so no database is touched).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const processPendingIntakeReceipts = vi.fn();
vi.mock("@/server/services/admissions/lead-intake", () => ({
  processPendingIntakeReceipts: (...args: unknown[]) => processPendingIntakeReceipts(...args),
}));

const SECRET = "unit-test-cron-secret-value-0001";
const URL = "http://localhost/api/internal/admissions-intake-worker";

function request(method: "GET" | "POST", headers: Record<string, string> = {}, url = URL) {
  return new Request(url, { method, headers });
}

async function route() {
  return import("@/app/api/internal/admissions-intake-worker/route");
}

describe("admissions intake worker authentication", () => {
  beforeEach(() => {
    processPendingIntakeReceipts.mockReset();
    processPendingIntakeReceipts.mockResolvedValue({ picked: 0, created: 0, duplicate: 0, retryable: 0, other: 0 });
    vi.stubEnv("CRON_SECRET", SECRET);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects a request without an Authorization header", async () => {
    const { POST } = await route();
    const res = await POST(request("POST"));
    expect(res.status).toBe(401);
    expect(processPendingIntakeReceipts).not.toHaveBeenCalled();
  });

  it("rejects a wrong secret", async () => {
    const { POST } = await route();
    const res = await POST(request("POST", { authorization: "Bearer unit-test-cron-secret-value-0002" }));
    expect(res.status).toBe(401);
    expect(processPendingIntakeReceipts).not.toHaveBeenCalled();
  });

  it("rejects malformed Authorization values", async () => {
    const { POST } = await route();
    for (const value of [SECRET, `Basic ${SECRET}`, `bearer ${SECRET}`, `Bearer  ${SECRET}`, `Bearer ${SECRET}extra`, "Bearer"]) {
      const res = await POST(request("POST", { authorization: value }));
      expect(res.status).toBe(401);
    }
    expect(processPendingIntakeReceipts).not.toHaveBeenCalled();
  });

  it("never accepts the secret from the URL", async () => {
    const { GET } = await route();
    const res = await GET(request("GET", {}, `${URL}?secret=${SECRET}&authorization=Bearer%20${SECRET}`));
    expect(res.status).toBe(401);
    expect(processPendingIntakeReceipts).not.toHaveBeenCalled();
  });

  it("fails closed when the server secret is missing or too short", async () => {
    const { POST } = await route();
    vi.stubEnv("CRON_SECRET", "");
    expect((await POST(request("POST", { authorization: "Bearer " }))).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "short");
    expect((await POST(request("POST", { authorization: "Bearer short" }))).status).toBe(401);
    expect(processPendingIntakeReceipts).not.toHaveBeenCalled();
  });

  it("runs one bounded pass with the correct secret (POST and GET)", async () => {
    const { POST, GET } = await route();
    const res = await POST(request("POST", { authorization: `Bearer ${SECRET}` }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(JSON.stringify(body)).not.toContain(SECRET);
    expect(processPendingIntakeReceipts).toHaveBeenCalledWith({ limit: 25 });

    expect((await GET(request("GET", { authorization: `Bearer ${SECRET}` }))).status).toBe(200);
  });

  it("returns 503 without internals when the pass fails", async () => {
    processPendingIntakeReceipts.mockRejectedValueOnce(new Error("SUPABASE_SECRET_KEY_NOT_CONFIGURED"));
    const { POST } = await route();
    const res = await POST(request("POST", { authorization: `Bearer ${SECRET}` }));
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain("SUPABASE");
  });
});

describe("cron bearer comparison", () => {
  it("is constant-time and never logs the secret", async () => {
    const { matchesCronBearer } = await import("@/lib/env/cron-auth");
    expect(matchesCronBearer(`Bearer ${SECRET}`, SECRET)).toBe(true);
    expect(matchesCronBearer(`Bearer ${SECRET}x`, SECRET)).toBe(false);
    expect(matchesCronBearer(null, SECRET)).toBe(false);
    expect(matchesCronBearer(`Bearer ${"a".repeat(2000)}`, SECRET)).toBe(false);

    const source = readFileSync(path.resolve(process.cwd(), "src/lib/env/cron-auth.ts"), "utf8");
    expect(source).toContain("timingSafeEqual");
    expect(source).not.toMatch(/console\.|logger\./);
    const worker = readFileSync(
      path.resolve(process.cwd(), "src/app/api/internal/admissions-intake-worker/route.ts"),
      "utf8",
    );
    expect(worker).toContain("isCronAuthorized");
    expect(worker).not.toMatch(/searchParams|console\.|logger\./);
  });
});
