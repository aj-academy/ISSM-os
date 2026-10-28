/**
 * Lead tracker closure: retry state machine (TS ↔ SQL), claim concurrency,
 * stale reclaim, attempt cap, crash recovery, stale-worker fencing,
 * exactly-once assignment and institution isolation.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ADMISSION_INTAKE_AUTO_RETRY_RESULTS,
  ADMISSION_INTAKE_MAX_AUTO_ATTEMPTS,
  ADMISSION_INTAKE_MONITOR_STATES,
  ADMISSION_INTAKE_TERMINAL_RESULTS,
  describeIntakeReceiptDisposition,
  isRetryEligibleOutcome,
} from "@/lib/admissions/intake-policy";
import { classifyMetaGraphFailure } from "@/lib/admissions/meta-lead-payload";
import { ADMISSION_INTAKE_RESULTS } from "@/types/admissions";
import {
  COUNSELLOR,
  INST,
  OTHER_COUNSELLOR,
  OTHER_INST,
  createIntakeHarness,
  intakePayload,
  recordMetaReceipt,
} from "../helpers/intake-harness";

const MIGRATION = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20260927120000_admissions_lead_tracker_reliability.sql"),
  "utf8",
).replace(/\r\n/g, "\n");

function claimRpcBody() {
  const start = MIGRATION.indexOf("create or replace function public.admissions_intake_claim_receipt");
  const end = MIGRATION.indexOf("$$;", start);
  return MIGRATION.slice(start, end);
}

function receiptIn(result: string, overrides: Partial<{ retry_eligible: boolean; attempt_number: number; last_attempt_at: string | null }> = {}) {
  return { result, retry_eligible: true, attempt_number: 1, last_attempt_at: "2026-09-27T09:00:00.000Z", ...overrides };
}

const T0 = Date.parse("2026-09-27T10:00:00.000Z");

describe("retry state machine: one canonical model in TS and SQL", () => {
  it("every canonical state has exactly one automatic / operator / never classification", () => {
    const auto = new Set<string>(["RECEIVED", ...ADMISSION_INTAKE_AUTO_RETRY_RESULTS]);
    const operator = new Set<string>(["AUTH_ERROR", "PERMANENT_FAILURE", "INVALID"]);
    const never = new Set<string>([...ADMISSION_INTAKE_TERMINAL_RESULTS]);
    for (const state of ADMISSION_INTAKE_RESULTS) {
      if (state === "PROCESSING") continue;
      const buckets = [auto.has(state), operator.has(state), never.has(state)].filter(Boolean);
      expect(buckets, state).toHaveLength(1);
    }
    expect(ADMISSION_INTAKE_RESULTS).toContain("FAILED");
  });

  it("automatic retry: RECEIVED, FAILED, PROVIDER_ERROR, RATE_LIMITED only", () => {
    for (const state of ["FAILED", "PROVIDER_ERROR", "RATE_LIMITED"]) {
      expect(describeIntakeReceiptDisposition(receiptIn(state), { manual: false, now: T0 }), state).toBe("CLAIMABLE");
    }
    expect(describeIntakeReceiptDisposition(receiptIn("RECEIVED", { retry_eligible: false }), { manual: false })).toBe(
      "CLAIMABLE",
    );
    for (const state of ["AUTH_ERROR", "PERMANENT_FAILURE", "INVALID"]) {
      expect(describeIntakeReceiptDisposition(receiptIn(state), { manual: false, now: T0 }), state).toBe("REPLAY");
      expect(describeIntakeReceiptDisposition(receiptIn(state), { manual: true, now: T0 }), state).toBe("CLAIMABLE");
    }
  });

  it("never retried: CREATED, DUPLICATE, AMBIGUOUS_DUPLICATE, TEST_EVENT, invalid data", () => {
    for (const state of ["CREATED", "DUPLICATE", "AMBIGUOUS_DUPLICATE", "TEST_EVENT", "SUCCESS_BATCH"]) {
      expect(describeIntakeReceiptDisposition(receiptIn(state), { manual: true, now: T0 }), state).toBe("REPLAY");
    }
    expect(isRetryEligibleOutcome("INVALID", "INVALID_MOBILE")).toBe(false);
    expect(
      describeIntakeReceiptDisposition(receiptIn("INVALID", { retry_eligible: false }), { manual: true, now: T0 }),
    ).toBe("REPLAY");
  });

  it("the SQL claim RPC uses the same terminal and automatic-retry sets", () => {
    const body = claimRpcBody();
    // Single atomic UPDATE … WHERE <claimable> … RETURNING: the row lock makes
    // a concurrent second claimer re-check the predicate and match nothing.
    expect(body).toMatch(/return query\s+update public\.admission_integration_intake_events e[\s\S]*returning e\.\*/);
    expect(body).not.toMatch(/\bselect\b/);
    const terminal = body.match(/e\.result not in \(([^)]*)\)/)?.[1] ?? "";
    for (const state of ["PROCESSING", ...ADMISSION_INTAKE_TERMINAL_RESULTS]) {
      expect(terminal, state).toContain(`'${state}'`);
    }
    const autoList = body.match(/p_max_attempts is null\s+or e\.result in \(([^)]*)\)/)?.[1] ?? "";
    expect(autoList.split(",").map((s) => s.trim().replace(/'/g, "")).sort()).toEqual(
      [...ADMISSION_INTAKE_AUTO_RETRY_RESULTS].sort(),
    );
    expect(body).toContain("e.attempt_number < p_max_attempts and e.result <> 'PERMANENT_FAILURE'");
    expect(body).toMatch(/e\.result = 'PROCESSING'\s+and e\.last_attempt_at < now\(\)/);
  });

  it("automatic claims skip operator-only states; manual claims take them", async () => {
    const h = createIntakeHarness();
    const receipt = await recordMetaReceipt(h);
    const claimed = await h.engine.claim(receipt, {});
    await h.engine.failClaimed(claimed!, classifyMetaGraphFailure(400, { error: { code: 190 } }));
    expect(h.receipts.get(receipt.id)!.result).toBe("AUTH_ERROR");
    expect(await h.engine.claim(h.receipts.get(receipt.id)!, {})).toBeNull();
    expect((await h.engine.claim(h.receipts.get(receipt.id)!, { manual: true }))?.attempt_number).toBe(2);
  });
});

describe("receipt claim concurrency, stale reclaim and attempt cap", () => {
  it("two workers claiming the same receipt: exactly one wins", async () => {
    const h = createIntakeHarness();
    const receipt = await recordMetaReceipt(h);
    const claims = await Promise.all([h.engine.claim(receipt, {}), h.engine.claim(receipt, {})]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(h.receipts.get(receipt.id)!.attempt_number).toBe(1);
  });

  it("a 2-minute-old PROCESSING claim is not reclaimable; one past the stale window is", async () => {
    let now = new Date(T0);
    const h = createIntakeHarness({ now: () => now });
    const receipt = await recordMetaReceipt(h);
    await h.engine.claim(receipt, {});

    now = new Date(T0 + 2 * 60_000);
    expect(await h.engine.claim(h.receipts.get(receipt.id)!, {})).toBeNull();
    expect(await h.engine.claim(h.receipts.get(receipt.id)!, { manual: true })).toBeNull();
    expect(describeIntakeReceiptDisposition(h.receipts.get(receipt.id)!, { manual: false, now: now.getTime() })).toBe(
      "IN_FLIGHT",
    );

    now = new Date(T0 + 10 * 60_000 + 1_000);
    const reclaimed = await h.engine.claim(h.receipts.get(receipt.id)!, {});
    expect(reclaimed?.attempt_number).toBe(2);
    expect(await h.engine.claim(h.receipts.get(receipt.id)!, {})).toBeNull();
  });

  it("exhausted attempts are never auto-retried and surface as PERMANENT_FAILURE", async () => {
    const h = createIntakeHarness();
    const receipt = await recordMetaReceipt(h);
    let last;
    for (let attempt = 1; attempt <= ADMISSION_INTAKE_MAX_AUTO_ATTEMPTS; attempt += 1) {
      const claimed = await h.engine.claim(h.receipts.get(receipt.id)!, {});
      expect(claimed?.attempt_number).toBe(attempt);
      last = await h.engine.failClaimed(claimed!, classifyMetaGraphFailure(503, {}));
    }
    expect(last!.result).toBe("PERMANENT_FAILURE");
    expect(last!.reason).toContain("RETRY_ATTEMPTS_EXHAUSTED");
    expect(last!.retryEligible).toBe(true);
    expect(await h.engine.claim(h.receipts.get(receipt.id)!, {})).toBeNull();
    expect(h.leads).toHaveLength(0);
  });

  it("an exhausted stale PROCESSING receipt is not reclaimed automatically", async () => {
    let now = new Date(T0);
    const h = createIntakeHarness({ now: () => now });
    const receipt = await recordMetaReceipt(h);
    const stored = h.receipts.get(receipt.id)!;
    stored.result = "PROCESSING";
    stored.attempt_number = ADMISSION_INTAKE_MAX_AUTO_ATTEMPTS;
    stored.last_attempt_at = new Date(T0).toISOString();
    now = new Date(T0 + 30 * 60_000);
    expect(await h.engine.claim(stored, {})).toBeNull();
    const resolved = await h.engine.resolveUnclaimed({ ...stored }, {});
    expect(resolved.result).toBe("PERMANENT_FAILURE");
    expect(h.assignments).toHaveLength(0);
  });
});

describe("crash recovery: lead created and assigned, crash before finalize", () => {
  it("receipt left PROCESSING is reclaimed after the stale window and reuses the lead", async () => {
    let now = new Date(T0);
    const h = createIntakeHarness({ now: () => now });
    h.faults.finalizeFailures = 2; // CREATED finalize and the FAILED fallback both lost
    const first = await h.engine.process(intakePayload());
    expect(first.result).toBe("FAILED");
    const receipt = h.receipts.get(first.intakeEventId!)!;
    expect(receipt.result).toBe("PROCESSING");
    expect(receipt.lead_id).toBe("lead-1");
    expect(h.leads).toHaveLength(1);
    expect(h.assignments).toHaveLength(1);

    now = new Date(T0 + 11 * 60_000);
    const recovered = await h.engine.process(intakePayload());
    expect(recovered.result).toBe("CREATED");
    expect(recovered.leadId).toBe("lead-1");
    expect(recovered.assignedToUserId).toBe(COUNSELLOR);
    expect(h.leads).toHaveLength(1);
    expect(h.assignments).toHaveLength(1);
    expect(h.receipts.get(first.intakeEventId!)!.result).toBe("CREATED");
    expect(h.counters.filter((c) => c.created === 1)).toHaveLength(1);
  });

  it("works without an external lead id (website hash key) via the receipt checkpoint", async () => {
    let now = new Date(T0);
    const h = createIntakeHarness({ now: () => now });
    const websitePayload = intakePayload({
      provider: "WEBSITE_API",
      source: "WEBSITE",
      idempotencyKey: "website:content:abc123",
      externalLeadId: null,
    });
    h.faults.finalizeFailures = 2;
    await h.engine.process(websitePayload);
    now = new Date(T0 + 11 * 60_000);
    const recovered = await h.engine.process(websitePayload);
    expect(recovered.result).toBe("CREATED");
    expect(recovered.leadId).toBe("lead-1");
    expect(h.leads).toHaveLength(1);
    expect(h.assignments).toHaveLength(1);
  });

  it("FAILED fallback keeps the checkpointed lead so the worker retry resumes it", async () => {
    const h = createIntakeHarness();
    h.faults.finalizeFailures = 1;
    const first = await h.engine.process(intakePayload({ externalLeadId: null, idempotencyKey: "website:x" }));
    expect(first.result).toBe("FAILED");
    expect(h.receipts.get(first.intakeEventId!)!.lead_id).toBe("lead-1");
    const retried = await h.engine.process(intakePayload({ externalLeadId: null, idempotencyKey: "website:x" }));
    expect(retried.result).toBe("CREATED");
    expect(h.leads).toHaveLength(1);
    expect(h.assignments).toHaveLength(1);
  });

  it("a timeline failure after CREATED is durable never flips the outcome", async () => {
    const h = createIntakeHarness();
    h.faults.timelineFailures = 1;
    const result = await h.engine.process(intakePayload());
    expect(result.result).toBe("CREATED");
    expect(h.receipts.get(result.intakeEventId!)!.result).toBe("CREATED");
    expect(h.warnings).toContain("Intake timeline write failed");
  });

  it("a stale worker that wakes up after reclaim cannot overwrite the new owner's outcome", async () => {
    let now = new Date(T0);
    const h = createIntakeHarness({ now: () => now });
    const receipt = await recordMetaReceipt(h);
    const workerA = await h.engine.claim(receipt, {});

    now = new Date(T0 + 11 * 60_000);
    const workerB = await h.engine.claim(h.receipts.get(receipt.id)!, {});
    expect(workerB?.attempt_number).toBe(2);
    expect((await h.engine.runClaimed(workerB!, intakePayload())).result).toBe("CREATED");

    await h.engine.runClaimed(workerA!, intakePayload());
    const stored = h.receipts.get(receipt.id)!;
    expect(stored.result).toBe("CREATED");
    expect(stored.lead_id).toBe("lead-1");
    expect(h.leads).toHaveLength(1);
    expect(h.assignments).toHaveLength(1);
    expect(h.warnings).toContain("Intake receipt changed owner before finalize; outcome not written");
    expect(h.counters.filter((c) => c.created === 1)).toHaveLength(1);
  });
});

describe("assignment exactly once; CRM reassignment still possible", () => {
  it("webhook replay, worker retry, cross-provider and double-submit never reassign", async () => {
    const h = createIntakeHarness();
    const meta = await h.engine.process(intakePayload());
    await h.engine.process(intakePayload());
    await Promise.all([h.engine.process(intakePayload()), h.engine.process(intakePayload())]);
    await h.engine.process(
      intakePayload({ provider: "GOOGLE_ADS_LEAD_FORMS", idempotencyKey: "google_ads:G1", externalLeadId: "G1", source: "GOOGLE_ADS" }),
    );
    await h.engine.process(
      intakePayload({ provider: "GOOGLE_SHEETS", idempotencyKey: "sheet:S:Leads:2", externalLeadId: "sheet:S:Leads:2", source: "GOOGLE_SHEETS" }),
    );
    await h.engine.process(
      intakePayload({ provider: "MANUAL_IMPORT", idempotencyKey: "import:b1:2", externalLeadId: "import:b1:2", source: "MANUAL_IMPORT" }),
    );
    expect(meta.result).toBe("CREATED");
    expect(h.leads).toHaveLength(1);
    expect(h.assignments).toHaveLength(1);
  });

  it("a CRM reassignment stands; later replays do not revert it", async () => {
    const h = createIntakeHarness();
    const created = await h.engine.process(intakePayload());
    h.crmReassign(created.leadId!, OTHER_COUNSELLOR);
    await h.engine.process(intakePayload());
    await h.engine.process(
      intakePayload({ provider: "GOOGLE_ADS_LEAD_FORMS", idempotencyKey: "google_ads:G1", externalLeadId: "G1" }),
    );
    expect(h.leads[0]!.assigned_to_user_id).toBe(OTHER_COUNSELLOR);
    expect(h.assignments.map((a) => a.kind)).toEqual(["AUTO", "CRM"]);
  });

  it("the SQL assign-once RPC only assigns unassigned, non-terminal leads", () => {
    const start = MIGRATION.indexOf("create or replace function public.admissions_intake_assign_lead_once");
    const body = MIGRATION.slice(start, MIGRATION.indexOf("$$;", start));
    expect(body).toContain("assigned_to_user_id is null");
    expect(body).toMatch(/institution_id = p_institution_id/);
  });
});

describe("Intake Monitor observability", () => {
  it("every canonical state is shown in exactly one summary card; FAILED is not merged", () => {
    for (const state of ADMISSION_INTAKE_RESULTS) {
      const cards = ADMISSION_INTAKE_MONITOR_STATES.filter((c) => c.results.includes(state));
      expect(cards, state).toHaveLength(1);
    }
    expect(ADMISSION_INTAKE_MONITOR_STATES.find((c) => c.label === "Temporary Failure")?.results).toEqual(["FAILED"]);
    expect(ADMISSION_INTAKE_MONITOR_STATES.find((c) => c.label === "Provider Error")?.results).toEqual([
      "PROVIDER_ERROR",
    ]);
  });

  it("the monitor table shows the compact columns and keeps secondary fields in details", () => {
    const source = readFileSync(
      path.resolve(process.cwd(), "src/components/admissions/intake-history-workspace.tsx"),
      "utf8",
    );
    for (const header of ["Received", "Provider", "Integration", "Result", "Lead ID", "Actions"]) {
      expect(source, header).toContain(`>${header}</th>`);
    }
    expect(source).not.toContain(">External ref</th>");
    expect(source).not.toContain(">Attempts</th>");
    expect(source).not.toContain(">Last attempt</th>");
    expect(source).not.toContain(">Reason</th>");
    expect(source).not.toContain(">Assignment</th>");
    expect(source).toContain("External Reference");
    expect(source).toContain("Attempts");
    expect(source).toContain("Last Attempt");
    expect(source).toContain("Assignment");
    expect(source).toContain("Apply Filters");
    expect(source).toContain("ADMISSION_INTAKE_MONITOR_STATES");
    expect(source).toContain("Auto-retry queued");
    expect(source).not.toMatch(/safe_retry_payload|receipt_ref/);
  });
});

describe("institution isolation", () => {
  it("the same provider lead id in two institutions creates two isolated leads", async () => {
    const h = createIntakeHarness();
    const a = await h.engine.process(intakePayload());
    const b = await h.engine.process(intakePayload({ institutionId: OTHER_INST }));
    expect(a.result).toBe("CREATED");
    expect(b.result).toBe("CREATED");
    expect(a.leadId).not.toBe(b.leadId);
    expect(h.leads.map((l) => l.institution_id).sort()).toEqual([INST, OTHER_INST].sort());
  });

  it("a receipt cannot be read or claimed through another institution", async () => {
    const h = createIntakeHarness();
    const receipt = await recordMetaReceipt(h);
    expect(await h.store.getReceipt(OTHER_INST, receipt.id)).toBeNull();
    expect(await h.store.claimReceipt(OTHER_INST, receipt.id, { maxAttempts: null, staleSeconds: 600 })).toBeNull();
    expect(
      await h.store.finalizeReceipt(
        OTHER_INST,
        receipt.id,
        {} as never,
        { result: "RECEIVED", attemptNumber: 0 },
      ),
    ).toBe(false);
  });

  it("the SQL claim RPC is institution-scoped and not callable by clients", () => {
    const body = claimRpcBody();
    expect(body).toContain("e.institution_id = p_institution_id");
    expect(MIGRATION).toMatch(
      /revoke all on function public\.admissions_intake_claim_receipt\([^)]*\)\s+from public, anon, authenticated/,
    );
  });
});
