/**
 * QA-only Collegedunia intake reclaim evidence using THIS worktree's reclaim path.
 * Refuses Production. Never prints secrets.
 *
 *   $env:CONFIRM_QA_COLLEGEDUNIA_RETRY="wfjfqrhrvfxhtehipnwv"
 *   node --import tsx --env-file=<qa-env-file> scripts/qa/collegedunia-intake-retry-evidence.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";

function refFromUrl(url) {
  const m = String(url || "").match(/https:\/\/([a-z0-9]+)\.supabase\.co/i);
  return m?.[1] ?? null;
}

function requireQa() {
  if (process.env.CONFIRM_QA_COLLEGEDUNIA_RETRY !== QA_REF) {
    throw new Error(`Refused: set CONFIRM_QA_COLLEGEDUNIA_RETRY=${QA_REF}`);
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const ref = refFromUrl(url);
  if (!ref) throw new Error("Refused: NEXT_PUBLIC_SUPABASE_URL missing");
  if (ref === PROD_REF) throw new Error("Refused: Production project");
  if (ref !== QA_REF) throw new Error(`Refused: expected QA ${QA_REF}, got ${ref}`);
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || secret.length < 20) throw new Error("Refused: service role key missing");
  return { url, secret, ref };
}

async function main() {
  const { url, secret, ref } = requireQa();
  const supabase = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const started = Date.now();
  const externalId = `QA-MBA-RETRY-${Date.now()}`;
  const mobile = `9${String(Date.now()).slice(-9)}`;
  const idempotencyKey = `collegedunia:${externalId}`;

  const { data: integrations, error: intErr } = await supabase
    .from("admission_integrations")
    .select("id, institution_id, provider, enabled")
    .eq("provider", "COLLEGEDUNIA")
    .eq("enabled", true)
    .limit(5);
  if (intErr) throw new Error(`integration lookup failed: ${intErr.code || "ERR"}`);
  if (!integrations?.length) throw new Error("No enabled COLLEGEDUNIA integration on QA");

  const integration = integrations[0];
  const institutionId = integration.institution_id;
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
  if (insertErr) {
    throw new Error(`receipt insert failed: ${insertErr.code || String(insertErr.message || "").slice(0, 120)}`);
  }

  const leadIntakeUrl = pathToFileURL(
    path.resolve(process.cwd(), "src/server/services/admissions/lead-intake.ts"),
  ).href;

  const t0 = Date.now();
  const { reclaimRetryableIntakeReceipt } = await import(leadIntakeUrl);
  const reclaimResult = await reclaimRetryableIntakeReceipt({
    institutionId,
    eventId: receiptId,
    delayMs: 50,
  });
  const reclaimLatencyMs = Date.now() - t0;

  const { data: after } = await supabase
    .from("admission_integration_intake_events")
    .select(
      "id, receipt_code, result, attempt_number, received_at, processed_at, lead_id, existing_lead_id, retry_eligible, error_summary, is_test, updated_at",
    )
    .eq("id", receiptId)
    .maybeSingle();

  let lead = null;
  if (after?.lead_id) {
    const { data } = await supabase
      .from("admission_leads")
      .select("id, lead_number, created_at, updated_at, intake_received_at, first_name, last_name")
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

  const processingLatencyMs =
    after?.processed_at && after?.received_at
      ? Date.parse(after.processed_at) - Date.parse(after.received_at)
      : null;

  const report = {
    ok:
      (after?.result === "CREATED" || reclaimResult?.result === "CREATED") &&
      (leadCount ?? 0) === 1 &&
      Boolean(after?.lead_id),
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
    retryLatencyMs: processingLatencyMs,
    leadId: after?.lead_id ?? null,
    leadNumber: lead?.lead_number ?? null,
    leadCreatedAt: lead?.created_at ?? null,
    leadUpdatedAt: lead?.updated_at ?? null,
    intakeReceivedAt: lead?.intake_received_at ?? null,
    leadCountForExternalId: leadCount ?? 0,
    vendorAckQueuedOrSent: ackQueued,
    elapsedMs: Date.now() - started,
  };

  const out = path.resolve(process.cwd(), "scripts/qa/.collegedunia-retry-evidence.json");
  writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 2;
}

main().catch((err) => {
  console.error(String(err?.message || err).slice(0, 240));
  process.exit(1);
});
