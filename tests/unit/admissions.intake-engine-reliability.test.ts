/**
 * Behavioural tests for the receipt-first intake engine using in-memory fakes.
 *
 * The fake claim implements the SQL predicate of
 * public.admissions_intake_claim_receipt independently, so these tests also
 * cross-check that the TypeScript disposition policy mirrors the database.
 */
import { describe, expect, it } from "vitest";
import {
  describeIntakeReceiptDisposition,
  classifyProviderNetworkFailure,
  isAutoRetryableIntakeResult,
  isRetryEligibleOutcome,
  safeIntakeErrorMessage,
} from "@/lib/admissions/intake-policy";
import { resolveIntakeSource } from "@/lib/admissions/lead-intake-helpers";
import { classifyMetaGraphFailure, metaFieldDataToRecord } from "@/lib/admissions/meta-lead-payload";
import {
  createAdmissionIntakeEngine,
  payloadFromSafeRetry,
  type IntakeReceiptRecord,
  type IntakeStore,
  type NewIntakeReceipt,
  type ProgrammeResolution,
  type ResolveAndCreateInput,
  type ResolveAndCreateOutcome,
} from "@/server/services/admissions/intake/engine";
import type { AdmissionLeadIntakePayload } from "@/types/admissions";

const INST = "11111111-1111-4111-8111-111111111111";
const INTEGRATION = "22222222-2222-4222-8222-222222222222";
const COUNSELLOR = "33333333-3333-4333-8333-333333333333";

type FakeLead = {
  id: string;
  mobile: string;
  email: string | null;
  external_lead_id: string | null;
  source: string;
  assigned_to_user_id: string | null;
  programme_id: string | null;
  admission_program_offering_id: string | null;
};

function createHarness(options: { now?: () => Date } = {}) {
  let clock = options.now ?? (() => new Date("2026-09-27T10:00:00.000Z"));
  const receipts = new Map<string, IntakeReceiptRecord>();
  const leads: FakeLead[] = [];
  const timeline: Array<{ leadId: string; eventType: string }> = [];
  const assignments: Array<{ leadId: string; assignee: string }> = [];
  const counters: Array<{ outcome: string | null; received: number; created: number }> = [];
  const warnings: string[] = [];
  const faults = {
    finalizeFailures: 0,
    resolveFailures: 0,
    programme: { ok: true, programmeId: null, offeringId: null } as ProgrammeResolution,
  };
  let seq = 0;

  const store: IntakeStore = {
    async insertReceiptIfAbsent(input: NewIntakeReceipt) {
      for (const existing of receipts.values()) {
        if (
          existing.institution_id === input.institutionId &&
          existing.provider === input.provider &&
          existing.idempotency_key === input.idempotencyKey
        ) {
          return { receipt: { ...existing }, inserted: false };
        }
      }
      seq += 1;
      const receipt: IntakeReceiptRecord = {
        id: `evt-${seq}`,
        institution_id: input.institutionId,
        integration_id: input.integrationId,
        provider: input.provider,
        idempotency_key: input.idempotencyKey,
        external_lead_id: input.externalLeadId,
        result: "RECEIVED",
        error_category: null,
        error_summary: null,
        lead_id: null,
        existing_lead_id: null,
        source: null,
        assignment_mode: null,
        assigned_to_user_id: null,
        attempt_number: 0,
        retry_eligible: false,
        needs_review: false,
        last_attempt_at: null,
        received_at: input.receivedAt,
        form_or_campaign: input.formOrCampaign,
        receipt_ref: input.receiptRef,
        safe_retry_payload: input.safeRetryPayload ?? {},
        is_test: input.isTest,
      };
      receipts.set(receipt.id, receipt);
      return { receipt: { ...receipt }, inserted: true };
    },
    async getReceipt(institutionId, eventId) {
      const r = receipts.get(eventId);
      return r && r.institution_id === institutionId ? { ...r } : null;
    },
    async claimReceipt(institutionId, eventId, { maxAttempts, staleSeconds }) {
      const e = receipts.get(eventId);
      if (!e || e.institution_id !== institutionId) return null;
      const nowMs = clock().getTime();
      const staleMs = Math.max(staleSeconds ?? 600, 60) * 1000;
      const eligible =
        e.result === "RECEIVED" ||
        (e.retry_eligible &&
          !["PROCESSING", "CREATED", "DUPLICATE", "AMBIGUOUS_DUPLICATE", "TEST_EVENT"].includes(e.result)) ||
        (e.result === "PROCESSING" &&
          e.last_attempt_at !== null &&
          Date.parse(e.last_attempt_at) < nowMs - staleMs);
      const underCap =
        maxAttempts === null || (e.attempt_number < maxAttempts && e.result !== "PERMANENT_FAILURE");
      if (!eligible || !underCap) return null;
      e.result = "PROCESSING";
      e.attempt_number += 1;
      e.last_attempt_at = clock().toISOString();
      return { ...e };
    },
    async finalizeReceipt(institutionId, eventId, patch) {
      if (faults.finalizeFailures > 0) {
        faults.finalizeFailures -= 1;
        throw new Error("connection reset");
      }
      const e = receipts.get(eventId);
      if (!e || e.institution_id !== institutionId) throw new Error("not found");
      Object.assign(e, {
        result: patch.result,
        error_category: patch.errorCategory,
        error_summary: patch.errorSummary,
        lead_id: patch.leadId,
        existing_lead_id: patch.existingLeadId,
        source: patch.source,
        assignment_mode: patch.assignmentMode,
        assigned_to_user_id: patch.assignedToUserId,
        needs_review: patch.needsReview,
        retry_eligible: patch.retryEligible,
        safe_retry_payload: patch.safeRetryPayload,
      });
    },
    async hasCreatedReceiptForLead(institutionId, leadId) {
      return [...receipts.values()].some(
        (r) => r.institution_id === institutionId && r.lead_id === leadId && r.result === "CREATED",
      );
    },
  };

  async function resolveAndCreateLead(input: ResolveAndCreateInput): Promise<ResolveAndCreateOutcome> {
    if (faults.resolveFailures > 0) {
      faults.resolveFailures -= 1;
      throw new Error("temporary database error");
    }
    if (input.externalLeadId) {
      const byExternal = leads.find((l) => l.external_lead_id === input.externalLeadId);
      if (byExternal) {
        return { outcome: "DUPLICATE", reason: "DUPLICATE_EXTERNAL_LEAD_ID", existingLeadId: byExternal.id };
      }
    }
    const byMobile = leads.find((l) => l.mobile === input.mobile);
    const byEmail = input.email ? leads.find((l) => l.email === input.email) : undefined;
    if (byMobile && byEmail && byMobile.id !== byEmail.id) {
      return {
        outcome: "AMBIGUOUS_DUPLICATE",
        reason: "AMBIGUOUS_MOBILE_EMAIL_CONFLICT",
        existingLeadId: byMobile.id,
        emailMatchLeadId: byEmail.id,
      };
    }
    if (byMobile) return { outcome: "DUPLICATE", reason: "DUPLICATE_MOBILE", existingLeadId: byMobile.id };
    if (byEmail) return { outcome: "DUPLICATE", reason: "DUPLICATE_EMAIL", existingLeadId: byEmail.id };
    const lead: FakeLead = {
      id: `lead-${leads.length + 1}`,
      mobile: input.mobile,
      email: input.email,
      external_lead_id: input.externalLeadId,
      source: input.source,
      assigned_to_user_id: null,
      programme_id: input.programmeId,
      admission_program_offering_id: input.offeringId,
    };
    leads.push(lead);
    return { outcome: "CREATED", lead };
  }

  const engine = createAdmissionIntakeEngine({
    store,
    now: () => clock(),
    leads: {
      async resolveProgramme() {
        return faults.programme;
      },
      resolveAndCreateLead,
      async getLead(_inst, leadId) {
        const lead = leads.find((l) => l.id === leadId);
        return lead ? { ...lead } : null;
      },
    },
    assignment: {
      async resolveAssignee() {
        return { assigneeUserId: COUNSELLOR, mode: "ROUND_ROBIN", fromPreferred: false };
      },
      async assignOnce({ leadId, assigneeUserId }) {
        const lead = leads.find((l) => l.id === leadId);
        if (!lead || lead.assigned_to_user_id) return false;
        lead.assigned_to_user_id = assigneeUserId;
        assignments.push({ leadId, assignee: assigneeUserId });
        return true;
      },
    },
    effects: {
      async bumpCounters(delta) {
        counters.push({ outcome: delta.outcome, received: delta.received, created: delta.created });
      },
      async recordTimeline(_inst, leadId, eventType) {
        timeline.push({ leadId, eventType });
      },
      warn(message) {
        warnings.push(message);
      },
    },
  });

  return {
    engine,
    receipts,
    leads,
    timeline,
    assignments,
    counters,
    warnings,
    faults,
    setClock(next: () => Date) {
      clock = next;
    },
  };
}

function payload(overrides: Partial<AdmissionLeadIntakePayload> = {}): AdmissionLeadIntakePayload {
  return {
    institutionId: INST,
    provider: "META_LEAD_ADS",
    integrationId: INTEGRATION,
    idempotencyKey: "meta:LG-1",
    externalLeadId: "LG-1",
    formOrCampaign: "Form A",
    source: "META_LEAD_ADS",
    firstName: "Riya",
    lastName: "Shah",
    mobile: "+91 98765 43210",
    email: "Riya@Example.com",
    ...overrides,
  };
}

/** Mirrors the Meta webhook: a reference-only receipt is persisted before any Graph fetch. */
async function recordMetaReceipt(h: ReturnType<typeof createHarness>, leadgenId = "LG-1") {
  const { receipt } = await h.engine.recordReceipt({
    institutionId: INST,
    provider: "META_LEAD_ADS",
    integrationId: INTEGRATION,
    idempotencyKey: `meta:${leadgenId}`,
    externalLeadId: leadgenId,
    formOrCampaign: null,
    receivedAt: "2026-09-27T10:00:00.000Z",
    receiptRef: { leadgen_id: leadgenId, page_id: "PAGE-1" },
    isTest: false,
  });
  return receipt;
}

describe("Meta failure injection: receipt survives, retry creates exactly once", () => {
  const graphFailures: Array<[string, () => ReturnType<typeof classifyMetaGraphFailure>, string]> = [
    ["HTTP 500", () => classifyMetaGraphFailure(500, { error: { code: 2 } }), "PROVIDER_ERROR"],
    [
      "timeout",
      () => {
        const err = new Error("aborted");
        err.name = "AbortError";
        return classifyProviderNetworkFailure(err);
      },
      "PROVIDER_ERROR",
    ],
    ["rate limit", () => classifyMetaGraphFailure(400, { error: { code: 4 } }), "RATE_LIMITED"],
    ["HTTP 429", () => classifyMetaGraphFailure(429, {}), "RATE_LIMITED"],
  ];

  for (const [label, failure, expected] of graphFailures) {
    it(`${label}: no lead, retryable receipt, then retry succeeds with one assignment`, async () => {
      const h = createHarness();
      const receipt = await recordMetaReceipt(h);
      expect(h.receipts.get(receipt.id)?.result).toBe("RECEIVED");

      const claimed = await h.engine.claim(receipt, {});
      expect(claimed?.attempt_number).toBe(1);
      const failed = await h.engine.failClaimed(claimed!, failure());
      expect(failed.result).toBe(expected);
      expect(failed.retryEligible).toBe(true);
      expect(h.leads).toHaveLength(0);

      const reclaimed = await h.engine.claim(h.receipts.get(receipt.id)!, {});
      expect(reclaimed?.attempt_number).toBe(2);
      const created = await h.engine.runClaimed(reclaimed!, payload());
      expect(created.result).toBe("CREATED");
      expect(h.leads).toHaveLength(1);
      expect(h.assignments).toHaveLength(1);

      // Provider redelivery after success replays; no second lead or assignment.
      const replay = await h.engine.process(payload());
      expect(replay.result).toBe("CREATED");
      expect(replay.replayed).toBe(true);
      expect(h.leads).toHaveLength(1);
      expect(h.assignments).toHaveLength(1);
    });
  }

  it("malformed Graph field_data is a provider error, never an empty invalid lead", async () => {
    expect(metaFieldDataToRecord({ not: "an array" })).toBeNull();
    const h = createHarness();
    const receipt = await recordMetaReceipt(h);
    const claimed = await h.engine.claim(receipt, {});
    const result = await h.engine.failClaimed(claimed!, {
      result: "PROVIDER_ERROR",
      category: "PROVIDER_ERROR",
      reason: "META_MALFORMED_FIELD_DATA",
    });
    expect(result.result).toBe("PROVIDER_ERROR");
    expect(h.leads).toHaveLength(0);
    expect([...h.receipts.values()].some((r) => r.result === "INVALID")).toBe(false);
  });

  it("auth failures (token expired) need operator review and are not picked by the worker", async () => {
    const auth = classifyMetaGraphFailure(400, { error: { code: 190 } });
    expect(auth.result).toBe("AUTH_ERROR");
    expect(isAutoRetryableIntakeResult("AUTH_ERROR")).toBe(false);
    const h = createHarness();
    const receipt = await recordMetaReceipt(h);
    const claimed = await h.engine.claim(receipt, {});
    const result = await h.engine.failClaimed(claimed!, auth);
    expect(result.needsReview).toBe(true);
    expect(result.retryEligible).toBe(true);
    expect(h.leads).toHaveLength(0);
    const stored = h.receipts.get(receipt.id)!;
    expect(describeIntakeReceiptDisposition(stored, { manual: true })).toBe("CLAIMABLE");
  });

  it("duplicate webhook delivery stores one receipt and creates one lead", async () => {
    const h = createHarness();
    const first = await recordMetaReceipt(h);
    const second = await recordMetaReceipt(h);
    expect(second.id).toBe(first.id);
    expect(h.receipts.size).toBe(1);
    expect(h.counters.filter((c) => c.received === 1)).toHaveLength(1);
  });

  it("exhausted automatic retries become PERMANENT_FAILURE but stay operator-retryable", async () => {
    const h = createHarness();
    const receipt = await recordMetaReceipt(h);
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const claimed = await h.engine.claim(h.receipts.get(receipt.id)!, {});
      expect(claimed?.attempt_number).toBe(attempt);
      await h.engine.failClaimed(claimed!, classifyMetaGraphFailure(503, {}));
    }
    const current = h.receipts.get(receipt.id)!;
    expect(await h.engine.claim(current, {})).toBeNull();
    const resolved = await h.engine.resolveUnclaimed(current, {});
    expect(resolved.result).toBe("PERMANENT_FAILURE");
    expect(resolved.retryEligible).toBe(true);

    const manual = await h.engine.claim(h.receipts.get(receipt.id)!, { manual: true });
    expect(manual?.attempt_number).toBe(6);
    const created = await h.engine.runClaimed(manual!, payload());
    expect(created.result).toBe("CREATED");
    expect(h.assignments).toHaveLength(1);
  });
});

describe("engine idempotency and concurrency", () => {
  it("concurrent deliveries of the same event create and assign exactly once", async () => {
    const h = createHarness();
    const results = await Promise.all([
      h.engine.process(payload()),
      h.engine.process(payload()),
      h.engine.process(payload()),
    ]);
    expect(h.leads).toHaveLength(1);
    expect(h.assignments).toHaveLength(1);
    expect(results.filter((r) => r.result === "CREATED" && !r.replayed)).toHaveLength(1);
    expect(h.receipts.size).toBe(1);
  });

  it("cross-provider: Meta then Google with the same mobile is a duplicate; primary source kept", async () => {
    const h = createHarness();
    const meta = await h.engine.process(payload());
    const google = await h.engine.process(
      payload({
        provider: "GOOGLE_ADS_LEAD_FORMS",
        idempotencyKey: "google_ads:GA-1",
        externalLeadId: "GA-1",
        source: "GOOGLE_ADS",
        mobile: "9876543210",
        email: null,
      }),
    );
    expect(meta.result).toBe("CREATED");
    expect(google.result).toBe("DUPLICATE");
    expect(google.existingLeadId).toBe(meta.leadId);
    expect(h.leads[0]!.source).toBe("META_LEAD_ADS");
    expect(h.assignments).toHaveLength(1);
    expect(h.timeline.some((t) => t.eventType === "INTEGRATION_DUPLICATE")).toBe(true);
  });

  it("mobile and email matching different leads is AMBIGUOUS and never assigned", async () => {
    const h = createHarness();
    await h.engine.process(payload({ idempotencyKey: "k1", externalLeadId: "a", email: "one@x.com" }));
    await h.engine.process(
      payload({ idempotencyKey: "k2", externalLeadId: "b", mobile: "9000000001", email: "two@x.com" }),
    );
    const ambiguous = await h.engine.process(
      payload({ idempotencyKey: "k3", externalLeadId: "c", mobile: "9876543210", email: "two@x.com" }),
    );
    expect(ambiguous.result).toBe("AMBIGUOUS_DUPLICATE");
    expect(ambiguous.needsReview).toBe(true);
    expect(isRetryEligibleOutcome("AMBIGUOUS_DUPLICATE", null)).toBe(false);
    expect(h.assignments).toHaveLength(2);
  });

  it("crash after lead creation completes the creation on retry without reassigning", async () => {
    const h = createHarness();
    h.faults.finalizeFailures = 1;
    const first = await h.engine.process(payload());
    expect(first.result).toBe("FAILED");
    expect(first.retryEligible).toBe(true);
    expect(h.leads).toHaveLength(1);
    expect(h.assignments).toHaveLength(1);

    const retried = await h.engine.process(payload());
    expect(retried.result).toBe("CREATED");
    expect(retried.leadId).toBe(h.leads[0]!.id);
    expect(retried.assignedToUserId).toBe(COUNSELLOR);
    expect(h.assignments).toHaveLength(1);
  });

  it("abandoned PROCESSING receipts become reclaimable only after the stale window", async () => {
    let now = new Date("2026-09-27T10:00:00.000Z");
    const h = createHarness({ now: () => now });
    const receipt = await recordMetaReceipt(h);
    await h.engine.claim(receipt, {});
    expect(await h.engine.claim(h.receipts.get(receipt.id)!, {})).toBeNull();
    const inFlight = await h.engine.resolveUnclaimed(h.receipts.get(receipt.id)!, {});
    expect(inFlight.result).toBe("PROCESSING");

    now = new Date("2026-09-27T10:11:00.000Z");
    const reclaimed = await h.engine.claim(h.receipts.get(receipt.id)!, {});
    expect(reclaimed?.attempt_number).toBe(2);
  });

  it("temporary internal errors are retryable and keep the safe retry payload", async () => {
    const h = createHarness();
    h.faults.resolveFailures = 1;
    const failed = await h.engine.process(payload());
    expect(failed.result).toBe("FAILED");
    expect(failed.errorCategory).toBe("INTERNAL_ERROR");
    const stored = h.receipts.get(failed.intakeEventId!)!;
    const restored = payloadFromSafeRetry(stored);
    expect(restored?.mobile).toBe("+91 98765 43210");
    const retried = await h.engine.process(payload());
    expect(retried.result).toBe("CREATED");
  });

  it("receipt persistence failure is reported, not silently dropped", async () => {
    const h = createHarness();
    const engineWithBrokenStore = createAdmissionIntakeEngine({
      store: {
        insertReceiptIfAbsent: async () => {
          throw new Error("db down");
        },
      } as unknown as IntakeStore,
      leads: {} as never,
      assignment: {} as never,
      effects: { bumpCounters: async () => {}, recordTimeline: async () => {}, warn: () => {} },
    });
    const result = await engineWithBrokenStore.process(payload());
    expect(result.reason).toBe("RECEIPT_PERSIST_FAILED");
    expect(result.retryEligible).toBe(true);
    expect(h.leads).toHaveLength(0);
  });
});

describe("validation, test events, programme mapping", () => {
  it("provider test submissions are recorded as TEST_EVENT and never create leads", async () => {
    const h = createHarness();
    const result = await h.engine.process(
      payload({ provider: "GOOGLE_ADS_LEAD_FORMS", idempotencyKey: "google_ads:test:T1", isTest: true }),
    );
    expect(result.result).toBe("TEST_EVENT");
    expect(h.leads).toHaveLength(0);
    expect(h.receipts.get(result.intakeEventId!)?.safe_retry_payload).toEqual({});
  });

  it("invalid data is terminal INVALID and not retry-eligible", async () => {
    const h = createHarness();
    const result = await h.engine.process(payload({ mobile: "123" }));
    expect(result.result).toBe("INVALID");
    expect(result.reason).toBe("INVALID_MOBILE");
    expect(result.retryEligible).toBe(false);
    expect(h.leads).toHaveLength(0);
  });

  it("unknown programme is held for mapping (raw value kept) and succeeds after mapping", async () => {
    const h = createHarness();
    h.faults.programme = { ok: false, reason: "UNKNOWN_PROGRAMME" };
    const held = await h.engine.process(payload({ programmeCode: "MBA-X" }));
    expect(held.result).toBe("INVALID");
    expect(held.reason).toBe("UNKNOWN_PROGRAMME");
    expect(held.needsReview).toBe(true);
    expect(held.retryEligible).toBe(true);
    expect(h.leads).toHaveLength(0);

    h.faults.programme = { ok: true, programmeId: "prog-1", offeringId: null };
    const manual = await h.engine.claim(h.receipts.get(held.intakeEventId!)!, { manual: true });
    const restored = payloadFromSafeRetry(manual!);
    expect(restored?.programmeCode).toBe("MBA-X");
    const created = await h.engine.runClaimed(manual!, restored!);
    expect(created.result).toBe("CREATED");
    expect(h.leads[0]!.programme_id).toBe("prog-1");
  });
});

describe("Excel/CSV → common intake → CRM lead (end to end with fakes)", () => {
  async function xlsxFile(rows: unknown[][]) {
    const XLSX = await import("xlsx");
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "Leads");
    const buffer = XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    return new File([buffer], "leads.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  }

  function importPayload(batchId: string, rowNumber: number, row: Record<string, string>) {
    const [firstName, ...rest] = (row.student_name ?? "").trim().split(/\s+/);
    return payload({
      provider: "MANUAL_IMPORT",
      integrationId: null,
      idempotencyKey: `import:${batchId}:${rowNumber}`,
      externalLeadId: `import:${batchId}:${rowNumber}`,
      formOrCampaign: "leads.xlsx",
      source: resolveIntakeSource(row.source) ?? "MANUAL_IMPORT",
      firstName: firstName ?? "",
      lastName: rest.join(" "),
      mobile: row.mobile ?? "",
      email: row.email || null,
      programmeCode: row.programme_code || null,
    });
  }

  it("imports XLSX rows, dedupes against existing leads, and is idempotent on re-confirm", async () => {
    const { parseImportFile } = await import("@/server/services/imports/parse-file");
    const file = await xlsxFile([
      ["Name", "", "Phone", "Email ID", "Course", "Source Name"],
      ["Riya Shah", "ignored", "+91 98765 43210", "riya@example.com", "MBA", "Facebook"],
      ["", "", "", "", "", ""],
      ["Aarav Mehta", "", "09123456789", "", "BBA", "Walk-in"],
      ["Riya S", "", "9876543210", "", "MBA", "Website"],
    ]);
    const rows = await parseImportFile(file, { rejectOverLimit: true });
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ student_name: "Riya Shah", mobile: "+91 98765 43210", source: "Facebook" });

    const h = createHarness();
    const first = [];
    for (const [index, row] of rows.entries()) {
      first.push(await h.engine.process(importPayload("batch-1", index + 2, row)));
    }
    expect(first.map((r) => r.result)).toEqual(["CREATED", "CREATED", "DUPLICATE"]);
    expect(h.leads.map((l) => l.source)).toEqual(["META_LEAD_ADS", "WALK_IN"]);
    expect(h.leads.map((l) => l.mobile)).toEqual(["9876543210", "9123456789"]);
    expect(h.assignments).toHaveLength(2);
    expect(h.timeline.filter((t) => t.eventType === "LEAD_IMPORTED")).toHaveLength(2);

    for (const [index, row] of rows.entries()) {
      await h.engine.process(importPayload("batch-1", index + 2, row));
    }
    expect(h.leads).toHaveLength(2);
    expect(h.assignments).toHaveLength(2);
  });

  it("parses CSV with BOM, quoted commas and a blank header column without shifting data", async () => {
    const { parseImportFile } = await import("@/server/services/imports/parse-file");
    const csv = '\uFEFFName,,Phone,Email\r\n"Shah, Riya",x,9876543210,riya@example.com\r\n,,,\r\n';
    const rows = await parseImportFile(new File([csv], "leads.csv", { type: "text/csv" }));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ student_name: "Shah, Riya", mobile: "9876543210", email: "riya@example.com" });
  });

  it("rejects files over the row limit instead of silently truncating", async () => {
    const { parseImportFile, IMPORT_FILE_MAX_ROWS } = await import("@/server/services/imports/parse-file");
    const lines = ["Name,Phone"];
    for (let i = 0; i <= IMPORT_FILE_MAX_ROWS; i += 1) lines.push(`Lead ${i},9${String(i).padStart(9, "0")}`);
    const file = new File([lines.join("\n")], "big.csv", { type: "text/csv" });
    await expect(parseImportFile(file, { rejectOverLimit: true })).rejects.toThrow(/at most/);
  });

  it("rejects unsupported file extensions", async () => {
    const { parseImportFile } = await import("@/server/services/imports/parse-file");
    await expect(parseImportFile(new File(["x"], "leads.txt", { type: "text/plain" }))).rejects.toThrow();
  });
});

describe("retry policy classification", () => {
  it("classifies HTTP failures", () => {
    expect(classifyMetaGraphFailure(500, null).result).toBe("PROVIDER_ERROR");
    expect(classifyMetaGraphFailure(408, null).result).toBe("PROVIDER_ERROR");
    expect(classifyMetaGraphFailure(401, null).result).toBe("AUTH_ERROR");
    expect(classifyMetaGraphFailure(400, { error: { code: 100 } }).result).toBe("PERMANENT_FAILURE");
    expect(classifyMetaGraphFailure(400, { error: { code: 613 } }).result).toBe("RATE_LIMITED");
  });

  it("never retries invalid data, duplicates, ambiguous, created or test events", () => {
    for (const result of ["DUPLICATE", "AMBIGUOUS_DUPLICATE", "CREATED", "TEST_EVENT"] as const) {
      expect(isRetryEligibleOutcome(result, null)).toBe(false);
    }
    expect(isRetryEligibleOutcome("INVALID", "INVALID_MOBILE")).toBe(false);
    expect(isRetryEligibleOutcome("INVALID", "UNKNOWN_PROGRAMME")).toBe(true);
    for (const result of ["FAILED", "PROVIDER_ERROR", "RATE_LIMITED"] as const) {
      expect(isRetryEligibleOutcome(result, null)).toBe(true);
    }
  });

  it("redacts credentials and URLs from persisted error messages", () => {
    const message = safeIntakeErrorMessage(
      "fetch https://graph.facebook.com/v21.0/1?access_token=EAAabc failed token=abc123 sb_secret_xyz",
    );
    expect(message).not.toContain("EAAabc");
    expect(message).not.toContain("abc123");
    expect(message).not.toContain("sb_secret_xyz");
    expect(message).not.toContain("graph.facebook.com");
  });
});
