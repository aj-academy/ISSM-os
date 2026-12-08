/**
 * Live QA evidence for Collegedunia reclaim. Skips unless explicitly confirmed.
 * Never logs secrets.
 */
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";
const confirmed = process.env.CONFIRM_QA_COLLEGEDUNIA_RETRY === QA_REF;

function refFromUrl(url: string | undefined) {
  const m = String(url || "").match(/https:\/\/([a-z0-9]+)\.supabase\.co/i);
  return m?.[1] ?? null;
}

describe.skipIf(!confirmed)("QA Collegedunia intake reclaim evidence", () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const ref = refFromUrl(url);
  let report: Record<string, unknown> | null = null;

  afterAll(() => {
    if (report) {
      writeFileSync(
        path.resolve(process.cwd(), "scripts/qa/.collegedunia-retry-evidence.json"),
        JSON.stringify(report, null, 2),
      );
    }
  });

  it("recovers a forced FAILED receipt into exactly one lead without partner resubmit", async () => {
    expect(ref).toBe(QA_REF);
    expect(ref).not.toBe(PROD_REF);
    expect(secret.length).toBeGreaterThan(20);

    const supabase = createClient(url, secret, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: integrations, error: intErr } = await supabase
      .from("admission_integrations")
      .select("id, institution_id, provider, enabled")
      .eq("provider", "COLLEGEDUNIA")
      .order("enabled", { ascending: false })
      .limit(5);
    expect(intErr).toBeNull();
    expect(integrations?.length).toBeGreaterThan(0);

    // Reclaim of an existing receipt does not require the connector to be enabled.
    const integration = integrations![0]!;
    const institutionId = integration.institution_id as string;
    const externalId = `QA-MBA-RETRY-${Date.now()}`;
    const mobile = `9${String(Date.now()).slice(-9)}`;
    const idempotencyKey = `collegedunia:${externalId}`;
    const receiptId = randomUUID();
    const receivedAt = new Date(Date.now() - 5_000).toISOString();

    const safeRetryPayload = {
      institutionId,
      provider: "COLLEGEDUNIA",
      integrationId: integration.id,
      idempotencyKey,
      externalLeadId: externalId,
      formOrCampaign: "QA_MBA_RETRY",
      source: "COLLEGEDUNIA",
      firstName: "Nikhil",
      lastName: "QARetry",
      middleName: null,
      mobile,
      email: `nikhil.qaretry.${Date.now()}@example.test`,
      programmeCode: null,
      enquirySummary: "Fictional MBA enquiry for Collegedunia reclaim QA",
      receivedAt,
      isTest: false,
      metadata: { qa: true, course: "MBA", fictional: true },
    };

    const { error: insertErr } = await supabase.from("admission_integration_intake_events").insert({
      id: receiptId,
      institution_id: institutionId,
      integration_id: integration.id,
      provider: "COLLEGEDUNIA",
      idempotency_key: idempotencyKey,
      external_lead_id: externalId,
      result: "FAILED",
      error_category: "INTERNAL_ERROR",
      error_summary: "QA_FORCED_TRANSIENT_FAILURE",
      attempt_number: 1,
      retry_eligible: true,
      received_at: receivedAt,
      last_attempt_at: receivedAt,
      safe_retry_payload: safeRetryPayload,
      is_test: false,
      form_or_campaign: "QA_MBA_RETRY",
      source: "COLLEGEDUNIA",
    });
    expect(insertErr).toBeNull();

    const { reclaimRetryableIntakeReceipt } = await import(
      "@/server/services/admissions/lead-intake"
    );
    const t0 = Date.now();
    const reclaimResult = await reclaimRetryableIntakeReceipt({
      institutionId,
      eventId: receiptId,
      delayMs: 50,
    });
    const reclaimLatencyMs = Date.now() - t0;

    const { data: after } = await supabase
      .from("admission_integration_intake_events")
      .select(
        "id, receipt_code, result, attempt_number, received_at, processed_at, lead_id, retry_eligible, error_summary, is_test",
      )
      .eq("id", receiptId)
      .maybeSingle();

    let lead: Record<string, unknown> | null = null;
    if (after?.lead_id) {
      const { data } = await supabase
        .from("admission_leads")
        .select("id, lead_number, created_at, updated_at, intake_received_at")
        .eq("id", after.lead_id)
        .maybeSingle();
      lead = data;
    }

    const { count: leadCount } = await supabase
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("external_provider", "COLLEGEDUNIA")
      .eq("external_lead_id", externalId);

    let ackQueued = 0;
    try {
      const { count } = await supabase
        .from("admission_vendor_acknowledgements")
        .select("id", { count: "exact", head: true })
        .eq("intake_event_id", receiptId)
        .in("status", ["QUEUED", "PROCESSING", "SENT"]);
      ackQueued = count ?? 0;
    } catch {
      ackQueued = -1;
    }

    const retryLatencyMs =
      after?.processed_at && after?.received_at
        ? Date.parse(after.processed_at) - Date.parse(after.received_at)
        : null;

    report = {
      ok: after?.result === "CREATED" && (leadCount ?? 0) === 1 && Boolean(after.lead_id),
      projectRef: ref,
      reclaimPath: "reclaimRetryableIntakeReceipt",
      reclaimResult: reclaimResult?.result ?? null,
      reclaimLatencyMs,
      receiptId: after?.id ?? receiptId,
      receiptCode: after?.receipt_code ?? null,
      result: after?.result ?? null,
      attemptNumber: after?.attempt_number ?? null,
      receivedAt: after?.received_at ?? null,
      processedAt: after?.processed_at ?? null,
      retryLatencyMs,
      leadId: after?.lead_id ?? null,
      leadNumber: lead?.lead_number ?? null,
      leadCreatedAt: lead?.created_at ?? null,
      leadUpdatedAt: lead?.updated_at ?? null,
      intakeReceivedAt: lead?.intake_received_at ?? null,
      leadCountForExternalId: leadCount ?? 0,
      vendorAckQueuedOrSent: ackQueued,
    };

    expect(reclaimResult?.result).toBe("CREATED");
    expect(after?.result).toBe("CREATED");
    expect(after?.attempt_number).toBeGreaterThanOrEqual(2);
    expect(leadCount).toBe(1);
    expect(after?.received_at).toBeTruthy();
    expect(after?.processed_at).toBeTruthy();
    expect(lead?.intake_received_at || after?.received_at).toBeTruthy();
    expect(lead?.created_at).toBeTruthy();
    expect(ackQueued === 0 || ackQueued === -1).toBe(true);
  }, 120_000);
});
