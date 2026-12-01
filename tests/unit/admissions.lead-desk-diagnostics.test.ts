import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";
const mocks = vi.hoisted(() => ({ listLeads: vi.fn(), error: vi.fn() }));
vi.mock("@/server/services/admissions/leads", () => ({ listLeads: mocks.listLeads }));
vi.mock("@/lib/logger/logger", () => ({ logger: { error: mocks.error } }));
import { POST } from "@/app/api/admissions/leads/desk-page/route";

describe("Lead Desk request diagnostics", () => {
  beforeEach(() => vi.clearAllMocks());
  it("returns successful rows without any KPI request", async () => {
    mocks.listLeads.mockResolvedValue({ rows: [{ id: "test", created_at: "2026-12-01" }], total: 1, page: 1, pageSize: 50, totalExact: true });
    const response = await POST(new Request("http://localhost/api/admissions/leads/desk-page", { method: "POST", body: "{}" }));
    expect(response.status).toBe(200);
    expect((await response.json()).rows).toHaveLength(1);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("server-timing")).toMatch(/^lead_page;dur=/);
  });
  it("correlates a statement timeout without logging submitted search data", async () => {
    mocks.listLeads.mockRejectedValue(new AppError("INTERNAL_ERROR", "Leads are taking too long.", { cause: { code: "57014" } }));
    const response = await POST(new Request("http://localhost/api/admissions/leads/desk-page", { method: "POST", body: JSON.stringify({ search: "private search" }) }));
    const body = await response.json();
    expect(response.status).toBe(500);
    expect(body.requestId).toBe(response.headers.get("x-request-id"));
    expect(body.message).toContain(body.requestId);
    expect(mocks.error.mock.calls[0][1]).toMatchObject({ databaseCode: "57014", timeout: "statement" });
    expect(JSON.stringify(mocks.error.mock.calls)).not.toContain("private search");
    expect(mocks.listLeads).toHaveBeenCalledTimes(1);
  });
  it("preserves permission denial without retry", async () => {
    mocks.listLeads.mockRejectedValue(new AppError("FORBIDDEN"));
    const response = await POST(new Request("http://localhost/api/admissions/leads/desk-page", { method: "POST", body: "{}" }));
    expect(response.status).toBe(403);
    expect(mocks.listLeads).toHaveBeenCalledTimes(1);
  });
});
