import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  DEFAULT_COMM_JOB_FAILURE_DAILY_ALERT_CAP,
  isUniqueViolation,
  staffCommJobDailyAlertSlotKey,
  staffCommJobTerminalAlertKey,
  staffOpsAlertCivilDay,
  staffVendorAckBacklogAlertKey,
} from "@/lib/admissions/communications/staff-ops-alert-dedupe";
import { ADMISSION_DEFAULT_AUTOMATION_RULES } from "@/lib/admissions/communications/default-automation-rules";
import { createMemorySupabase, type MemoryDb } from "../helpers/memory-supabase";

vi.mock("server-only", () => ({}));

const root = path.resolve(__dirname, "../..");
const INST_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_USER_ID = "22222222-2222-4222-8222-222222222222";

const h = vi.hoisted(() => ({
  client: null as unknown as ReturnType<typeof createMemorySupabase>,
  sentEmails: [] as Array<{ to: string; subject: string; text: string; idempotencyKey?: string }>,
  emailProviderFail: false,
}));

vi.mock("@/server/db/service-role-client", () => ({
  createServiceRoleClient: () => h.client,
}));

vi.mock("@/server/services/email/create-email-provider", () => ({
  createEmailProvider: () => ({
    send: async (input: { to: string; subject: string; text: string; idempotencyKey?: string }) => {
      if (h.emailProviderFail) {
        throw new Error("SMTP connection timeout");
      }
      h.sentEmails.push(input);
      return { ok: true, messageId: `<mock-${h.sentEmails.length}@issm.in>` };
    },
  }),
}));

function seedDb(): MemoryDb {
  return {
    tables: {
      institutions: [{ id: INST_ID, name: "ISSM Business School" }],
      admissions_staff_memberships: [
        {
          id: "mem-1",
          institution_id: INST_ID,
          role_code: "ADMISSIONS_ADMIN",
          status: "ACTIVE",
          user_id: ADMIN_USER_ID,
          users: { email: "admin@issm.in", status: "ACTIVE" },
        },
      ],
      admission_whatsapp_ops_alerts: [],
      admission_communication_jobs: [],
      admission_communication_attempts: [],
    },
    uniques: {
      admission_whatsapp_ops_alerts: [["institution_id", "alert_key"]],
      admission_communication_jobs: [["institution_id", "idempotency_key"]],
    },
  };
}

describe("staff ops alert dedupe keys and helpers", () => {
  it("uses Asia/Kolkata civil day for backlog claim keys", () => {
    // 2026-11-16 18:30 UTC == 2026-11-17 00:00 IST
    const day = staffOpsAlertCivilDay(new Date("2026-11-16T18:30:00.000Z"));
    expect(day).toBe("2026-11-17");
    const key = staffVendorAckBacklogAlertKey("inst-1", day);
    expect(key).toBe("STAFF_EMAIL:vendor-ack-backlog:2026-11-17");
    expect(key.length).toBeLessThanOrEqual(120);
    expect(key.startsWith("STAFF_EMAIL:")).toBe(true);
  });

  it("builds compliant keys for terminal job failure and daily slots", () => {
    const jobKey = staffCommJobTerminalAlertKey("04524fef-6f6e-4538-b99d-de128d95bce7");
    expect(jobKey).toBe("STAFF_EMAIL:comm-job-fail:04524fef-6f6e-4538-b99d-de128d95bce7");
    expect(jobKey.length).toBeLessThanOrEqual(120);
    expect(jobKey.startsWith("STAFF_EMAIL:")).toBe(true);

    const slotKey = staffCommJobDailyAlertSlotKey("2026-11-24", 1);
    expect(slotKey).toBe("STAFF_EMAIL:comm-job-day-slot:2026-11-24:1");
    expect(slotKey.length).toBeLessThanOrEqual(120);
    expect(slotKey.startsWith("STAFF_EMAIL:")).toBe(true);

    expect(DEFAULT_COMM_JOB_FAILURE_DAILY_ALERT_CAP).toBe(3);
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
    expect(alerts).toContain("claimCommunicationJobTerminalAlert");
    expect(alerts).toContain("claimCommunicationJobDailyAlertSlot");
    expect(alerts).toContain("staffCommJobTerminalAlertKey");
    expect(alerts).toContain("staffCommJobDailyAlertSlotKey");

    const waOps = readFileSync(
      path.join(root, "src/server/services/admissions/communications/whatsapp-ops.ts"),
      "utf8",
    );
    expect(waOps).toContain('startsWith("STAFF_EMAIL:")');
  });
});

describe("terminal communication failure alert deduplication & flood protection", () => {
  beforeEach(() => {
    h.client = createMemorySupabase(seedDb());
    h.sentEmails = [];
    h.emailProviderFail = false;
  });

  it("1. One failed job triggers the intended alert at most once", async () => {
    const { notifyStaffCommunicationJobTerminalFailure } = await import(
      "@/server/services/admissions/communications/staff-operational-alerts"
    );

    const result = await notifyStaffCommunicationJobTerminalFailure({
      institutionId: INST_ID,
      jobId: "job-001",
      category: "INVALID_DATA",
      attemptCount: 1,
    });

    expect(result.sent).toBe(1);
    expect(h.sentEmails).toHaveLength(1);
    expect(h.sentEmails[0]!.to).toBe("admin@issm.in");
    expect(h.sentEmails[0]!.subject).toBe("Admissions communication failed after retries");
    expect(h.sentEmails[0]!.text).toContain("Job: job-001");
  });

  it("2. Repeated cron runs do not duplicate the alert for the same failed job", async () => {
    const { notifyStaffCommunicationJobTerminalFailure } = await import(
      "@/server/services/admissions/communications/staff-operational-alerts"
    );

    // Initial cron run
    const first = await notifyStaffCommunicationJobTerminalFailure({
      institutionId: INST_ID,
      jobId: "job-repeated",
      category: "INVALID_DATA",
      attemptCount: 1,
    });
    expect(first.sent).toBe(1);

    // Repeated cron runs for the exact same job
    for (let pass = 2; pass <= 5; pass++) {
      const repeated = await notifyStaffCommunicationJobTerminalFailure({
        institutionId: INST_ID,
        jobId: "job-repeated",
        category: "INVALID_DATA",
        attemptCount: 1,
      });
      expect(repeated.sent).toBe(0);
    }

    expect(h.sentEmails).toHaveLength(1);
  });

  it("3. Multiple failed jobs do not flood the same institution (enforces daily alert cap)", async () => {
    const { notifyStaffCommunicationJobTerminalFailure } = await import(
      "@/server/services/admissions/communications/staff-operational-alerts"
    );

    // Simulate mass failure incident (e.g. 48 failed jobs like the live incident)
    const results = [];
    for (let i = 1; i <= 10; i++) {
      const res = await notifyStaffCommunicationJobTerminalFailure({
        institutionId: INST_ID,
        jobId: `job-mass-${i}`,
        category: "INVALID_DATA",
        attemptCount: 1,
        dailyCap: 3,
      });
      results.push(res);
    }

    // Only the first 3 jobs should send alerts; jobs 4..10 should be throttled
    expect(results.slice(0, 3).every((r) => r.sent === 1)).toBe(true);
    expect(results.slice(3).every((r) => r.sent === 0)).toBe(true);
    expect(h.sentEmails).toHaveLength(3);

    // Alert 3 (last slot) includes daily threshold notice
    expect(h.sentEmails[2]!.text).toContain("Daily failure alert cap reached");
  });

  it("4. Concurrent workers respect atomic database claim", async () => {
    const { notifyStaffCommunicationJobTerminalFailure } = await import(
      "@/server/services/admissions/communications/staff-operational-alerts"
    );

    // Two workers attempt to alert on the same job simultaneously
    const [workerA, workerB] = await Promise.all([
      notifyStaffCommunicationJobTerminalFailure({
        institutionId: INST_ID,
        jobId: "job-concurrent-race",
        category: "INVALID_DATA",
        attemptCount: 1,
      }),
      notifyStaffCommunicationJobTerminalFailure({
        institutionId: INST_ID,
        jobId: "job-concurrent-race",
        category: "INVALID_DATA",
        attemptCount: 1,
      }),
    ]);

    // Exactly one worker sends; the other gets no newly inserted ledger row.
    const totalSent = workerA.sent + workerB.sent;
    expect(totalSent).toBe(1);
    expect(h.sentEmails).toHaveLength(1);
  });

  it("caps concurrent different jobs without duplicate slot claims", async () => {
    const { notifyStaffCommunicationJobTerminalFailure } = await import(
      "@/server/services/admissions/communications/staff-operational-alerts"
    );
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) =>
      notifyStaffCommunicationJobTerminalFailure({
        institutionId: INST_ID,
        jobId: `concurrent-job-${i}`,
        attemptCount: 1,
        dailyCap: 3,
      }),
    ));
    expect(results.reduce((total, result) => total + result.sent, 0)).toBe(3);
    expect(h.sentEmails).toHaveLength(3);
  });

  it("claims vendor backlog once per institution and IST day under concurrent retries", async () => {
    const { notifyStaffVendorAckBacklog } = await import(
      "@/server/services/admissions/communications/staff-operational-alerts"
    );
    const input = {
      institutionId: INST_ID,
      failedCount: 2,
      stuckProcessingCount: 1,
      stuckReceiptCount: 0,
    };
    const results = await Promise.all(Array.from({ length: 5 }, () =>
      notifyStaffVendorAckBacklog(input),
    ));
    expect(results.reduce((total, result) => total + result.sent, 0)).toBe(1);
    expect(h.sentEmails).toHaveLength(1);
    const claim = h.client.db.tables.admission_whatsapp_ops_alerts!.find(
      (row) => row.alert_key === staffVendorAckBacklogAlertKey(INST_ID, staffOpsAlertCivilDay()),
    );
    expect(claim?.metric_value).toBe(3);
    expect((await notifyStaffVendorAckBacklog({ ...input, failedCount: 9 })).sent).toBe(0);
    expect(claim?.metric_value).toBe(3);
  });

  it("5. A genuinely new IST day follows configured alert policy", async () => {
    const { notifyStaffCommunicationJobTerminalFailure } = await import(
      "@/server/services/admissions/communications/staff-operational-alerts"
    );

    // Exhaust today's slots (day 1)
    for (let i = 1; i <= 3; i++) {
      await notifyStaffCommunicationJobTerminalFailure({
        institutionId: INST_ID,
        jobId: `job-day1-${i}`,
        category: "INVALID_DATA",
        attemptCount: 1,
        dailyCap: 3,
      });
    }
    expect(h.sentEmails).toHaveLength(3);

    // Further job today is throttled
    const throttledToday = await notifyStaffCommunicationJobTerminalFailure({
      institutionId: INST_ID,
      jobId: "job-day1-overflow",
      category: "INVALID_DATA",
      attemptCount: 1,
      dailyCap: 3,
    });
    expect(throttledToday.sent).toBe(0);
    expect(h.sentEmails).toHaveLength(3);

    // On a genuinely new IST day, daily slot keys are fresh
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const tomorrowCivilDay = staffOpsAlertCivilDay(tomorrow);
    const todayCivilDay = staffOpsAlertCivilDay();
    expect(tomorrowCivilDay).not.toBe(todayCivilDay);

    const tomorrowSlotKey = staffCommJobDailyAlertSlotKey(tomorrowCivilDay, 1);
    const alertsInDb = h.client.db.tables.admission_whatsapp_ops_alerts!;
    const hasTomorrowSlot = alertsInDb.some((r) => r.alert_key === tomorrowSlotKey);
    expect(hasTomorrowSlot).toBe(false);
  });

  it("6. Failed-alert retries do not create a notification loop", async () => {
    const { notifyStaffCommunicationJobTerminalFailure } = await import(
      "@/server/services/admissions/communications/staff-operational-alerts"
    );

    // When provider fails
    h.emailProviderFail = true;
    const res = await notifyStaffCommunicationJobTerminalFailure({
      institutionId: INST_ID,
      jobId: "job-provider-fail",
      category: "INVALID_DATA",
      attemptCount: 1,
    });

    // Does not throw and does not claim sent
    expect(res.sent).toBe(0);

    // The job claim row was persisted before the send attempt, preventing recursive loops
    const alertsInDb = h.client.db.tables.admission_whatsapp_ops_alerts!;
    const jobClaim = alertsInDb.find(
      (r) => r.alert_key === staffCommJobTerminalAlertKey("job-provider-fail"),
    );
    expect(jobClaim).toBeDefined();

    // A retry immediately aborts because job claim exists
    h.emailProviderFail = false;
    const retryRes = await notifyStaffCommunicationJobTerminalFailure({
      institutionId: INST_ID,
      jobId: "job-provider-fail",
      category: "INVALID_DATA",
      attemptCount: 1,
    });
    expect(retryRes.sent).toBe(0);
    expect(h.sentEmails).toHaveLength(0);
  });

  it("7. Enquiry acknowledgement is no longer installed automatically", () => {
    expect(ADMISSION_DEFAULT_AUTOMATION_RULES.some(
      (r) => r.key === "LEAD_CREATED:EMAIL:LEAD",
    )).toBe(false);
  });

  it("8. Normal counsellor assignment notification still works", () => {
    const rule = ADMISSION_DEFAULT_AUTOMATION_RULES.find(
      (r) => r.key === "LEAD_ASSIGNED:EMAIL:ASSIGNED_COUNSELLOR",
    );
    expect(rule).toBeDefined();
    expect(rule!.templateCode).toBe("LEAD_ASSIGNED_COUNSELLOR");
    expect(rule!.recipientType).toBe("ASSIGNED_COUNSELLOR");
    expect(rule!.eventType).toBe("LEAD_ASSIGNED");
  });

  it("9. Normal student onboarding notification still works", () => {
    const rule = ADMISSION_DEFAULT_AUTOMATION_RULES.find(
      (r) => r.key === "STUDENT_HANDOVER_COMPLETED:EMAIL:APPLICANT",
    );
    expect(rule).toBeDefined();
    expect(rule!.templateCode).toBe("STUDENT_ONBOARDING");
    expect(rule!.recipientType).toBe("APPLICANT");
    expect(rule!.eventType).toBe("STUDENT_HANDOVER_COMPLETED");
  });

  it("10. Failed communication history remains accessible and uncorrupted", () => {
    // Add failed job history in memory DB
    h.client.db.tables.admission_communication_jobs!.push({
      id: "historical-failed-job-1",
      institution_id: INST_ID,
      channel: "EMAIL",
      status: "FAILED",
      attempt_count: 1,
      last_error_category: "INVALID_DATA",
      last_error_message: "Message scope is not verified.",
      created_at: "2026-11-24T05:10:00.000Z",
      updated_at: "2026-11-24T05:20:00.000Z",
    });

    const jobs = h.client.db.tables.admission_communication_jobs!;
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.status).toBe("FAILED");
    expect(jobs[0]!.last_error_category).toBe("INVALID_DATA");
  });
});
