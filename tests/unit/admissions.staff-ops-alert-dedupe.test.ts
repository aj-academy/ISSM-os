import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  isUniqueViolation,
  staffOpsAlertCivilDay,
  staffVendorAckBacklogAlertKey,
} from "@/lib/admissions/communications/staff-ops-alert-dedupe";

const root = path.resolve(__dirname, "../..");

describe("staff ops alert dedupe", () => {
  it("uses Asia/Kolkata civil day for backlog claim keys", () => {
    // 2026-11-16 18:30 UTC == 2026-11-17 00:00 IST
    const day = staffOpsAlertCivilDay(new Date("2026-11-16T18:30:00.000Z"));
    expect(day).toBe("2026-11-17");
    const key = staffVendorAckBacklogAlertKey("inst-1", day);
    expect(key).toBe("STAFF_EMAIL:vendor-ack-backlog:2026-11-17");
    expect(key.length).toBeLessThanOrEqual(120);
    expect(key.startsWith("STAFF_EMAIL:")).toBe(true);
  });

  it("detects Postgres unique violations used for once-per-day claim", () => {
    expect(isUniqueViolation({ code: "23505" })).toBe(true);
    expect(isUniqueViolation({ message: "duplicate key value violates unique constraint" })).toBe(
      true,
    );
    expect(isUniqueViolation({ code: "42P01" })).toBe(false);
  });

  it("claims before SMTP send and filters STAFF_EMAIL keys from WhatsApp ops UI", () => {
    const alerts = readFileSync(
      path.join(root, "src/server/services/admissions/communications/staff-operational-alerts.ts"),
      "utf8",
    );
    const fnStart = alerts.indexOf("export async function notifyStaffVendorAckBacklog");
    expect(fnStart).toBeGreaterThan(-1);
    const fnBody = alerts.slice(fnStart, fnStart + 1800);
    expect(fnBody).toContain("claimVendorAckBacklogAlertDay");
    expect(fnBody).toContain("staffOpsAlertCivilDay");
    expect(fnBody.indexOf("claimVendorAckBacklogAlertDay")).toBeLessThan(fnBody.indexOf("provider.send"));

    const waOps = readFileSync(
      path.join(root, "src/server/services/admissions/communications/whatsapp-ops.ts"),
      "utf8",
    );
    expect(waOps).toContain('startsWith("STAFF_EMAIL:")');
  });
});
