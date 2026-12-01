import { describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  listLeads: vi.fn(),
  countLeadQueues: vi.fn().mockResolvedValue({ ALL: 7 }),
}));
vi.mock("@/server/services/admissions/leads", () => ({
  ...mocks, listAssignableLeadStaff: vi.fn(),
}));
vi.mock("@/server/db/authenticated-client", () => ({ createAuthenticatedServerClient: vi.fn().mockResolvedValue({}) }));
vi.mock("@/server/authz/admissions", () => ({ requireAdmissionsUser: vi.fn().mockResolvedValue({ session: { user: { institution_id: "test" } } }) }));
vi.mock("@/server/services/admissions/lead-sources", () => ({ listLeadSources: vi.fn() }));
vi.mock("@/server/services/admissions/applications", () => ({ listOpenOfferingsForApplications: vi.fn() }));
vi.mock("@/server/services/timetable/timezone", () => ({ getInstitutionTimezone: vi.fn() }));
import { POST } from "@/app/api/admissions/leads/desk-bootstrap/route";

describe("KPI bootstrap after a failed primary read", () => {
  it("returns KPI results without a hidden retry through the total path", async () => {
    const response = await POST(new Request("http://localhost/api/admissions/leads/desk-bootstrap", {
      method: "POST",
      body: JSON.stringify({ skipList: true, skipTotal: true, skipCatalogues: true }),
    }));
    const result = await response.json();
    expect(result.ok).toBe(true);
    expect(result.queueCounts).toEqual({ ALL: 7 });
    expect(result.queueCountsUnavailable).toBe(false);
    expect(result.totalExact).toBe(false);
    expect(mocks.listLeads).not.toHaveBeenCalled();
    expect(mocks.countLeadQueues).toHaveBeenCalledOnce();
  });
});
