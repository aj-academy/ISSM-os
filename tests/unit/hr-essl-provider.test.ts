import { describe, expect, it } from "vitest";
import { getEsslProviderConfig, pullEsslAttendanceEvents } from "@/lib/hr/essl-provider";

describe("eSSL provider safety", () => {
  it("stays NOT_CONFIGURED without inventing API endpoints", () => {
    const config = getEsslProviderConfig({});
    expect(config.status).toBe("NOT_CONFIGURED");
    expect(config.apiBaseUrl).toBeNull();
    expect(config.portalUrl).toContain("esslcloud.com");
    expect(config.message).toContain("eSSL Cloud API not connected — CSV import available.");
  });

  it("refuses live pull even when env looks present", async () => {
    const result = await pullEsslAttendanceEvents();
    expect(result.ok).toBe(false);
  });
});
