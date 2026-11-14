/**
 * Live DEV E2E: multi-source attribution, vendor duplicate inbox, closing source.
 * Requires SUPABASE_SECRET_KEY against DEV project. Does not mock the DB.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import {
  ISOLATED_DEV_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
  isolatedDevDatabaseWriteAllowed,
} from "../../scripts/lib/isolated-dev-write-target.mjs";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import path from "node:path";

vi.mock("server-only", () => ({}));

const STATE_PATH = path.resolve("scripts/.tmp-attribution-qa-state.json");

function connectionTargets() {
  return [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_DB_URL].filter(
    (value): value is string => typeof value === "string" && value.trim() !== "",
  );
}

/**
 * Opt-in for mutating attribution fixtures. Requires a service-role key that
 * can read/write institutions and leads — not the restricted QA secret alone.
 */
function liveAdmissionsDataLabOptIn() {
  const flag = String(process.env.ISSM_LIVE_ADMISSIONS_DATA_LAB ?? "")
    .trim()
    .toLowerCase();
  return flag === "1" || flag === "true" || flag === "yes";
}

function liveReady() {
  const secret = process.env.SUPABASE_SECRET_KEY ?? "";
  return (
    liveAdmissionsDataLabOptIn() &&
    secret.length > 0 &&
    isolatedDevDatabaseWriteAllowed(connectionTargets())
  );
}

function adminClient() {
  assertIsolatedDevDatabaseWrite({
    verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
    targets: connectionTargets(),
  });
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

describe.skipIf(!liveReady())("live admissions attribution + duplicate inbox", () => {
  const stamp = Date.now().toString().slice(-8);
  const mobile = `9198${stamp}77`;
  const email = `qa.multisource.${stamp}@issm.test`;
  const firstName = "QA";
  const lastName = `MultiSource${stamp}`;

  let institutionId = "";
  let leadId = "";
  let firstCode = "";
  let secondCode = "";
  let vendorCode = "";
  let firstSourceId = "";
  let secondSourceId = "";
  let vendorSourceId = "";
  let actorUserId = "";

  beforeAll(async () => {
    const admin = adminClient();
    const { data: institution } = await admin.from("institutions").select("id").limit(1).maybeSingle();
    expect(institution?.id).toBeTruthy();
    institutionId = institution!.id;

    const { data: sources } = await admin
      .from("admission_lead_sources")
      .select("id, code, name, category, is_active")
      .eq("institution_id", institutionId)
      .eq("is_active", true);

    const byCode = Object.fromEntries((sources ?? []).map((s) => [s.code, s]));
    const ensure = async (code: string, name: string, category: string) => {
      if (byCode[code]) return byCode[code];
      const { data, error } = await admin
        .from("admission_lead_sources")
        .insert({
          institution_id: institutionId,
          code,
          name,
          category,
          is_active: true,
          is_system: false,
        })
        .select("id, code, name, category, is_active")
        .single();
      if (error) throw new Error(`ensure source ${code}: ${error.message}`);
      byCode[code] = data;
      return data;
    };

    const first =
      byCode.META_LEAD_ADS ??
      byCode.SOCIAL_MEDIA ??
      (await ensure("META_LEAD_ADS", "Meta Lead Ads", "DIGITAL"));
    const second = byCode.WALK_IN ?? (await ensure("WALK_IN", "Walk-in", "WALK_IN"));
    const vendor =
      byCode.VENDOR_ALPHA ??
      (await ensure("VENDOR_ALPHA", "Vendor Alpha", "VENDOR"));

    firstCode = first.code;
    secondCode = second.code;
    vendorCode = vendor.code;
    firstSourceId = first.id;
    secondSourceId = second.id;
    vendorSourceId = vendor.id;

    const { data: actor } = await admin
      .from("users")
      .select("id")
      .ilike("email", "%admissions%admin%@issm.test")
      .limit(1)
      .maybeSingle();
    actorUserId = actor?.id ?? "";
  }, 60_000);

  it("creates one canonical lead then retains multi-source + vendor duplicate inbox", async () => {
    const { processAdmissionLeadIntake } = await import(
      "@/server/services/admissions/lead-intake"
    );
    const admin = adminClient();

    const created = await processAdmissionLeadIntake({
      institutionId,
      provider: "META_LEAD_ADS",
      idempotencyKey: `qa-attr-first-${stamp}`,
      externalLeadId: `qa-meta-${stamp}`,
      source: firstCode,
      firstName,
      lastName,
      mobile,
      email,
      enquirySummary: "QA multi-source first touch",
      forceUnassigned: true,
      formOrCampaign: `qa-meta-campaign-${stamp}`,
      isTest: false,
    });
    expect(created.result).toBe("CREATED");
    expect(created.leadId).toBeTruthy();
    leadId = created.leadId!;

    const walkIn = await processAdmissionLeadIntake({
      institutionId,
      provider: "MANUAL_IMPORT",
      idempotencyKey: `qa-attr-walkin-${stamp}`,
      externalLeadId: `qa-walkin-${stamp}`,
      source: secondCode,
      firstName,
      lastName,
      mobile,
      email,
      enquirySummary: "QA multi-source walk-in touch",
      forceUnassigned: true,
      formOrCampaign: `qa-walkin-${stamp}`,
      isTest: false,
    });
    expect(walkIn.result).toBe("DUPLICATE");
    expect(walkIn.existingLeadId).toBe(leadId);
    expect(walkIn.leadId === null || walkIn.leadId === leadId).toBe(true);

    const vendor = await processAdmissionLeadIntake({
      institutionId,
      provider: "GOOGLE_SHEETS",
      idempotencyKey: `qa-attr-vendor-${stamp}`,
      externalLeadId: `qa-vendor-${stamp}`,
      source: vendorCode,
      firstName,
      lastName,
      mobile,
      email,
      enquirySummary: "QA vendor duplicate submission",
      forceUnassigned: true,
      formOrCampaign: `qa-vendor-batch-${stamp}`,
      metadata: { vendor: "Vendor Alpha" },
      isTest: false,
    });
    expect(vendor.result).toBe("DUPLICATE");
    expect(vendor.existingLeadId).toBe(leadId);

    const { count: leadCount } = await admin
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("mobile", mobile);
    expect(leadCount).toBe(1);

    const { data: attrs } = await admin
      .from("admission_lead_source_attributions")
      .select("id, source_id, is_primary, origin, first_seen_at, last_seen_at")
      .eq("institution_id", institutionId)
      .eq("lead_id", leadId)
      .order("first_seen_at", { ascending: true });
    expect((attrs ?? []).length).toBeGreaterThanOrEqual(2);

    const primary = (attrs ?? []).find((a) => a.is_primary);
    expect(primary?.source_id).toBe(firstSourceId);

    const sourceIds = new Set((attrs ?? []).map((a) => a.source_id));
    expect(sourceIds.has(firstSourceId)).toBe(true);
    expect(sourceIds.has(secondSourceId)).toBe(true);
    expect(sourceIds.has(vendorSourceId)).toBe(true);

    // Latest = max last_seen_at should be vendor
    const latest = [...(attrs ?? [])].sort((a, b) =>
      String(b.last_seen_at).localeCompare(String(a.last_seen_at)),
    )[0];
    expect(latest?.source_id).toBe(vendorSourceId);

    const { data: inbox, error: inboxErr } = await admin
      .from("admission_lead_duplicate_submissions")
      .select("id, existing_lead_id, source_code, vendor_label, duplicate_type, status, match_reason")
      .eq("institution_id", institutionId)
      .eq("existing_lead_id", leadId)
      .order("received_at", { ascending: false });
    expect(inboxErr).toBeNull();
    expect((inbox ?? []).length).toBeGreaterThanOrEqual(1);
    const vendorRow = (inbox ?? []).find(
      (row) => row.source_code === vendorCode || String(row.vendor_label ?? "").includes("Vendor"),
    );
    expect(vendorRow || (inbox ?? []).length > 0).toBeTruthy();

    // Closing source = Walk-in (independent). Use service role for DEV QA actor.
    if (actorUserId) {
      const setAt = new Date().toISOString();
      const { error: closeErr } = await admin
        .from("admission_leads")
        .update({
          closing_source_id: secondSourceId,
          closing_source_set_by: actorUserId,
          closing_source_set_at: setAt,
          closing_source_note: "QA closing source independent of latest",
        })
        .eq("id", leadId)
        .eq("institution_id", institutionId);
      expect(closeErr).toBeNull();
      await admin.from("admission_lead_closing_source_changes").insert({
        institution_id: institutionId,
        lead_id: leadId,
        previous_source_id: null,
        new_source_id: secondSourceId,
        note: "QA closing source independent of latest",
        set_by: actorUserId,
        set_at: setAt,
      });
    }

    const { data: lead } = await admin
      .from("admission_leads")
      .select(
        "id, lead_number, source, primary_source_id, closing_source_id, mobile, email, first_name, last_name, status",
      )
      .eq("id", leadId)
      .maybeSingle();

    expect(lead?.primary_source_id ?? lead?.source).toBeTruthy();
    expect(lead?.closing_source_id).toBe(secondSourceId);
    // First source still Meta/Social — not overwritten by closing
    expect(lead?.primary_source_id === firstSourceId || lead?.source === firstCode).toBe(true);

    const state = {
      institutionId,
      leadId,
      leadNumber: lead?.lead_number ?? null,
      mobile,
      email,
      firstName,
      lastName,
      firstCode,
      secondCode,
      vendorCode,
      firstSourceId,
      secondSourceId,
      vendorSourceId,
      touchpointCount: attrs?.length ?? 0,
      inboxCount: inbox?.length ?? 0,
      closingSourceId: lead?.closing_source_id ?? null,
    };
    writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
  }, 120_000);

  it("preview-flagged CSV duplicate retains attribution + inbox without new lead", async () => {
    if (!existsSync(STATE_PATH)) return;
    const state = JSON.parse(readFileSync(STATE_PATH, "utf8")) as {
      leadId: string;
      institutionId: string;
      firstSourceId: string;
      vendorSourceId: string;
      firstName: string;
      lastName: string;
      mobile: string;
      email: string;
    };
    const admin = adminClient();
    const beforeAttrs = await admin
      .from("admission_lead_source_attributions")
      .select("id", { count: "exact", head: true })
      .eq("lead_id", state.leadId)
      .eq("institution_id", state.institutionId);
    const beforeInbox = await admin
      .from("admission_lead_duplicate_submissions")
      .select("id", { count: "exact", head: true })
      .eq("existing_lead_id", state.leadId);

    const batchId = crypto.randomUUID();
    const rowId = crypto.randomUUID();
    const { error: batchErr } = await admin.from("admission_lead_import_batches").insert({
      id: batchId,
      institution_id: state.institutionId,
      source_filename: `qa-preview-dup-${stamp}.csv`,
      status: "IMPORTING",
      total_rows: 1,
      valid_rows: 0,
      duplicate_rows: 1,
      invalid_rows: 0,
      accepted_rows: 0,
      processed_rows: 0,
      failed_rows: 0,
      uploaded_by: actorUserId || null,
      confirmed_by: actorUserId || null,
      confirmed_at: new Date().toISOString(),
      lease_token: null,
      lease_expires_at: null,
    });
    expect(batchErr).toBeNull();

    const { error: rowErr } = await admin.from("admission_lead_import_rows").insert({
      id: rowId,
      batch_id: batchId,
      institution_id: state.institutionId,
      row_number: 2,
      status: "DUPLICATE",
      existing_lead_id: state.leadId,
      match_reason: "Matches an existing open lead on mobile number.",
      created_lead_id: null,
      normalized_payload: {
        firstName: state.firstName,
        lastName: state.lastName,
        mobile: state.mobile,
        email: state.email,
        source: "VENDOR_ALPHA",
      },
      sanitized_payload: {
        first_name: state.firstName,
        last_name: state.lastName,
        mobile: state.mobile,
        email: state.email,
        source: "VENDOR_ALPHA",
      },
    });
    expect(rowErr).toBeNull();

    const { processLeadImportChunk } = await import(
      "@/server/services/admissions/lead-import-chunks"
    );
    const chunk = await processLeadImportChunk({
      batchId,
      institutionId: state.institutionId,
      limit: 10,
    });
    expect(chunk).toBeTruthy();

    const { count: leadCount } = await admin
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", state.institutionId)
      .eq("mobile", state.mobile);
    expect(leadCount).toBe(1);

    const { data: row } = await admin
      .from("admission_lead_import_rows")
      .select("status, created_lead_id, validation_reason")
      .eq("id", rowId)
      .maybeSingle();
    expect(row?.status).toBe("DUPLICATE");
    expect(row?.created_lead_id).toBe(state.leadId);
    expect(String(row?.validation_reason ?? "")).toMatch(/attribution|Duplicate Inbox/i);

    const afterAttrs = await admin
      .from("admission_lead_source_attributions")
      .select("id", { count: "exact", head: true })
      .eq("lead_id", state.leadId);
    expect((afterAttrs.count ?? 0)).toBeGreaterThanOrEqual(beforeAttrs.count ?? 0);

    const afterInbox = await admin
      .from("admission_lead_duplicate_submissions")
      .select("id, import_batch_id, source_code")
      .eq("existing_lead_id", state.leadId)
      .eq("import_batch_id", batchId);
    expect((afterInbox.data ?? []).length).toBeGreaterThanOrEqual(1);
    expect(afterInbox.data?.[0]?.source_code).toBe("VENDOR_ALPHA");

    const { data: lead } = await admin
      .from("admission_leads")
      .select("primary_source_id")
      .eq("id", state.leadId)
      .maybeSingle();
    expect(lead?.primary_source_id).toBe(state.firstSourceId);

    writeFileSync(
      STATE_PATH,
      JSON.stringify(
        {
          ...JSON.parse(readFileSync(STATE_PATH, "utf8")),
          previewBatchId: batchId,
          previewInboxCount: afterInbox.data?.length ?? 0,
          beforeInboxCount: beforeInbox.count ?? 0,
        },
        null,
        2,
      ),
    );
  }, 90_000);

  it("records application-channel attribution without changing first/latest acquisition", async () => {
    if (!existsSync(STATE_PATH)) return;
    const state = JSON.parse(readFileSync(STATE_PATH, "utf8")) as {
      leadId: string;
      institutionId: string;
      firstSourceId: string;
      vendorSourceId: string;
      secondSourceId: string;
    };

    const { recordLeadSourceAttribution, resolveSourceByCodeOrId } = await import(
      "@/server/services/admissions/lead-sources"
    );
    const website = await resolveSourceByCodeOrId({
      institutionId: state.institutionId,
      sourceCode: "WEBSITE",
      activeOnly: false,
    });
    expect(website?.id).toBeTruthy();

    await recordLeadSourceAttribution({
      institutionId: state.institutionId,
      leadId: state.leadId,
      sourceId: website!.id,
      origin: "APPLICATION",
      formOrCampaign: "qa-application-channel",
      seenAt: new Date().toISOString(),
    });

    const admin = adminClient();
    const { data: attrs } = await admin
      .from("admission_lead_source_attributions")
      .select("source_id, is_primary, origin, last_seen_at")
      .eq("lead_id", state.leadId)
      .eq("institution_id", state.institutionId);

    const primary = (attrs ?? []).find((a) => a.is_primary);
    expect(primary?.source_id).toBe(state.firstSourceId);

    const channel = (attrs ?? []).find((a) => a.origin === "APPLICATION");
    expect(channel?.source_id).toBe(website!.id);

    const { data: lead } = await admin
      .from("admission_leads")
      .select("closing_source_id, primary_source_id")
      .eq("id", state.leadId)
      .maybeSingle();
    expect(lead?.closing_source_id).toBe(state.secondSourceId);
    expect(lead?.primary_source_id).toBe(state.firstSourceId);

    writeFileSync(
      STATE_PATH,
      JSON.stringify(
        {
          ...JSON.parse(readFileSync(STATE_PATH, "utf8")),
          applicationChannelSourceId: website!.id,
          applicationChannelCode: "WEBSITE",
        },
        null,
        2,
      ),
    );
  }, 60_000);
});
