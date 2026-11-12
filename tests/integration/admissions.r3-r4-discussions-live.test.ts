/**
 * Live DEV acceptance: R3/R4 authenticated RLS, FORCE RLS, and Process Queue
 * membership reconciliation against shared business-journey helpers.
 *
 * Credentials from gitignored .env.identities.local — never printed.
 * Service role is used only for setup/cleanup, FORCE RLS SQL, and batch reads
 * that mirror Applications enrich-then-filter semantics.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  ISOLATED_DEV_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
  isolatedDevDatabaseWriteAllowed,
} from "../../scripts/lib/isolated-dev-write-target.mjs";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  BUSINESS_QUEUE_STAGE_ORDER,
  countBusinessQueueFromSnapshots,
  getCurrentBusinessRound,
  isBusinessQueuePending,
  type AdmissionBusinessRoundId,
  type BusinessJourneySnapshot,
} from "@/lib/admissions/business-journey";

function connectionTargets() {
  return [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_DB_URL].filter(
    (value): value is string => typeof value === "string" && value.trim() !== "",
  );
}

function assertIsolatedDevTarget() {
  assertIsolatedDevDatabaseWrite({
    verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
    targets: connectionTargets(),
  });
}

function loadEnvFile(file: string) {
  const map: Record<string, string> = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).replace(/^['"]|['"]$/g, "");
  }
  return map;
}

function loadEnv() {
  // CI has no DEV secrets — do not pull local identity/env files into the process.
  if (process.env.CI === "true" || process.env.GITHUB_ACTIONS === "true") return;
  const local = loadEnvFile(path.resolve(".env.local"));
  const ids = loadEnvFile(path.resolve(".env.identities.local"));
  for (const [k, v] of Object.entries({ ...local, ...ids })) {
    if (process.env[k] === undefined) process.env[k] = v;
  }
}

loadEnv();

/**
 * Requires ISSM_LIVE_ADMISSIONS_DATA_LAB=1 plus a true service-role key that can
 * read public.institutions. The admissions QA publishable/secret pair alone is
 * not enough (42501 on institutions) and must not run these mutating suites.
 */
function liveAdmissionsDataLabOptIn() {
  const flag = String(process.env.ISSM_LIVE_ADMISSIONS_DATA_LAB ?? "")
    .trim()
    .toLowerCase();
  return flag === "1" || flag === "true" || flag === "yes";
}

function liveReady() {
  const secret = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  return (
    liveAdmissionsDataLabOptIn() &&
    secret.length > 0 &&
    isolatedDevDatabaseWriteAllowed(connectionTargets())
  );
}

function adminClient() {
  if (!liveReady()) {
    throw new Error("adminClient requires configured DEV Supabase env");
  }
  assertIsolatedDevTarget();
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY)!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

async function signInAs(emailKey: string, passwordKey: string): Promise<SupabaseClient | null> {
  const email = process.env[emailKey];
  const password = process.env[passwordKey];
  const publishable =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!email || !password || !publishable) return null;
  assertIsolatedDevTarget();
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, publishable, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) {
    console.warn(`sign-in failed for ${emailKey}: ${error.code ?? "auth"}`);
    return null;
  }
  return client;
}

async function queryForceRls() {
  const pat = process.env.SUPABASE_ACCESS_TOKEN;
  if (!pat) return null;
  assertIsolatedDevTarget();
  const sql = `
    select c.relname as table_name,
           c.relrowsecurity as rls_enabled,
           c.relforcerowsecurity as force_rls
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname in ('admission_counsellor_discussions','admission_fee_discussions')
    order by 1;
  `;
  const res = await fetch(
    `https://api.supabase.com/v1/projects/${ISOLATED_DEV_PROJECT_REF}/database/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${pat}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query: sql }),
    },
  );
  if (!res.ok) return null;
  return (await res.json()) as Array<{
    table_name: string;
    rls_enabled: boolean;
    force_rls: boolean;
  }>;
}

/** Minimal snapshot batch using service role — same fields as production helper. */
async function loadSnapshotsForReconcile(
  admin: SupabaseClient,
  institutionId: string,
): Promise<Map<string, BusinessJourneySnapshot>> {
  const { data: apps, error } = await admin
    .from("admission_applications")
    .select("id, status")
    .eq("institution_id", institutionId);
  if (error) throw error;
  const map = new Map<string, BusinessJourneySnapshot>();
  const ids = (apps ?? []).map((a) => a.id as string);
  for (const app of apps ?? []) {
    map.set(app.id as string, {
      applicationStatus: app.status as BusinessJourneySnapshot["applicationStatus"],
      documentsState: null,
      eligibilityStatus: null,
      assessmentState: "pending",
      interviewState: "pending",
      counsellorDiscussionStatus: null,
      selectionDecision: null,
      feeDiscussionStatus: null,
      offerStatus: null,
      confirmationStatus: null,
      handoverStatus: null,
    });
  }
  if (ids.length === 0) return map;

  const [
    docs,
    eligibility,
    attempts,
    interviews,
    counselling,
    selection,
    fees,
    offers,
    confirmations,
    handovers,
  ] = await Promise.all([
    admin
      .from("admission_application_documents")
      .select("application_id, document_status")
      .eq("institution_id", institutionId)
      .in("application_id", ids),
    admin
      .from("admission_eligibility_reviews")
      .select("application_id, status")
      .eq("institution_id", institutionId)
      .in("application_id", ids),
    admin
      .from("admission_assessment_attempts")
      .select("application_id, result, attempt_status")
      .eq("institution_id", institutionId)
      .in("application_id", ids),
    admin
      .from("admission_interviews")
      .select("application_id, status")
      .eq("institution_id", institutionId)
      .in("application_id", ids),
    admin
      .from("admission_counsellor_discussions")
      .select("application_id, status")
      .eq("institution_id", institutionId)
      .in("application_id", ids),
    admin
      .from("admission_selection_decisions")
      .select("application_id, decision")
      .eq("institution_id", institutionId)
      .in("application_id", ids),
    admin
      .from("admission_fee_discussions")
      .select("application_id, status")
      .eq("institution_id", institutionId)
      .in("application_id", ids),
    admin
      .from("admission_offers")
      .select("application_id, status")
      .eq("institution_id", institutionId)
      .in("application_id", ids),
    admin
      .from("admission_confirmations")
      .select("application_id, status")
      .eq("institution_id", institutionId)
      .in("application_id", ids),
    admin
      .from("admission_student_handovers")
      .select("application_id, status")
      .eq("institution_id", institutionId)
      .in("application_id", ids),
  ]);

  for (const row of docs.data ?? []) {
    const snap = map.get(row.application_id as string);
    if (!snap) continue;
    const status = String(row.document_status ?? "");
    if (status === "VERIFIED" || status === "ACCEPTED") snap.documentsState = "COMPLETE";
    else if (status === "ACTION_REQUIRED" || status === "REJECTED") snap.documentsState = "ACTION_REQUIRED";
    else if (!snap.documentsState) snap.documentsState = "INCOMPLETE";
  }
  for (const row of eligibility.data ?? []) {
    const snap = map.get(row.application_id as string);
    if (snap) snap.eligibilityStatus = String(row.status ?? "");
  }
  for (const row of attempts.data ?? []) {
    const snap = map.get(row.application_id as string);
    if (!snap) continue;
    if (String(row.result) === "PASS" || String(row.attempt_status) === "COMPLETED") {
      snap.assessmentState = "completed";
    } else if (String(row.result) === "FAIL") {
      snap.assessmentState = "blocked";
    } else if (snap.assessmentState !== "completed" && snap.assessmentState !== "blocked") {
      snap.assessmentState = "pending";
    }
  }
  for (const row of interviews.data ?? []) {
    const snap = map.get(row.application_id as string);
    if (!snap) continue;
    if (String(row.status) === "COMPLETED") snap.interviewState = "completed";
    else if (String(row.status) === "CANCELLED") continue;
    else if (snap.interviewState !== "completed") snap.interviewState = "pending";
  }
  for (const row of counselling.data ?? []) {
    const snap = map.get(row.application_id as string);
    if (snap) {
      snap.counsellorDiscussionStatus =
        String(row.status) === "COMPLETED" ? "COMPLETED" : "DRAFT";
    }
  }
  for (const row of selection.data ?? []) {
    const snap = map.get(row.application_id as string);
    if (snap) snap.selectionDecision = String(row.decision ?? "");
  }
  for (const row of fees.data ?? []) {
    const snap = map.get(row.application_id as string);
    if (snap) {
      snap.feeDiscussionStatus = String(row.status) === "COMPLETED" ? "COMPLETED" : "DRAFT";
    }
  }
  for (const row of offers.data ?? []) {
    const snap = map.get(row.application_id as string);
    if (!snap) continue;
    const status = String(row.status ?? "");
    if (status === "ACCEPTED") snap.offerStatus = "ACCEPTED";
    else if (!snap.offerStatus || snap.offerStatus === "ISSUED") snap.offerStatus = status;
  }
  for (const row of confirmations.data ?? []) {
    const snap = map.get(row.application_id as string);
    if (snap) snap.confirmationStatus = String(row.status ?? "");
  }
  for (const row of handovers.data ?? []) {
    const snap = map.get(row.application_id as string);
    if (snap) snap.handoverStatus = String(row.status ?? "");
  }
  return map;
}

describe.skipIf(!liveReady())("live R3/R4 RLS + queue reconciliation", () => {
  let admin: SupabaseClient;
  let applicationId = "";
  let institutionId = "";
  let counsellorId: string | null = null;
  let feeId: string | null = null;
  let actorUserId: string | null = null;

  beforeAll(async () => {
    admin = adminClient();
    const { data: institution, error: institutionError } = await admin
      .from("institutions")
      .select("id")
      .limit(1)
      .maybeSingle();
    institutionId = institution?.id ?? "";
    if (!institutionId) {
      throw new Error(
        `Admissions data lab blocked: cannot read institutions` +
          ` (${institutionError?.code ?? "no-row"} ${institutionError?.message ?? "empty"}).` +
          ` Use a service-role key with table grants and ISSM_LIVE_ADMISSIONS_DATA_LAB=1.`,
      );
    }

    const { data: user } = await admin
      .from("users")
      .select("id")
      .eq("institution_id", institutionId)
      .limit(1)
      .maybeSingle();
    actorUserId = user?.id ?? null;

    const { data: app } = await admin
      .from("admission_applications")
      .select("id")
      .eq("institution_id", institutionId)
      .eq("status", "SUBMITTED")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    applicationId = app?.id ?? "";
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    if (feeId) await admin.from("admission_fee_discussions").delete().eq("id", feeId);
    if (counsellorId) await admin.from("admission_counsellor_discussions").delete().eq("id", counsellorId);
  });

  it("FORCE RLS is active on counsellor and fee discussion tables", async () => {
    const rows = await queryForceRls();
    if (!rows) {
      // Management API PAT not available in this process — migration unit test
      // already asserts FORCE RLS SQL; authenticated RLS tests below still run.
      console.warn("SKIP FORCE RLS live query: SUPABASE_ACCESS_TOKEN unavailable");
      return;
    }
    const byName = Object.fromEntries(rows.map((r) => [r.table_name, r]));
    expect(byName.admission_counsellor_discussions?.rls_enabled).toBe(true);
    expect(byName.admission_counsellor_discussions?.force_rls).toBe(true);
    expect(byName.admission_fee_discussions?.rls_enabled).toBe(true);
    expect(byName.admission_fee_discussions?.force_rls).toBe(true);
  }, 60_000);

  it("authorised admissions staff can read/write same-institution R3 and R4 rows", async () => {
    expect(applicationId).toBeTruthy();

    await admin.from("admission_fee_discussions").delete().eq("application_id", applicationId);
    await admin.from("admission_counsellor_discussions").delete().eq("application_id", applicationId);

    const staff =
      (await signInAs("DEV_ADMISSIONS_ADMIN_EMAIL", "DEV_ADMISSIONS_ADMIN_PASSWORD")) ||
      (await signInAs("DEV_ADMISSIONS_OFFICER_EMAIL", "DEV_ADMISSIONS_OFFICER_PASSWORD")) ||
      (await signInAs("DEV_ADMISSIONS_COUNSELLOR_EMAIL", "DEV_ADMISSIONS_COUNSELLOR_PASSWORD"));
    expect(staff, "authorised admissions identity required").toBeTruthy();

    const { data: draft, error: draftError } = await staff!
      .from("admission_counsellor_discussions")
      .insert({
        institution_id: institutionId,
        application_id: applicationId,
        status: "DRAFT",
        interest_level: "HIGH",
        remarks: "QA authenticated R3 draft",
        created_by: actorUserId,
        updated_by: actorUserId,
      })
      .select("id, status, institution_id, application_id")
      .single();
    expect(draftError).toBeNull();
    expect(draft?.status).toBe("DRAFT");
    expect(draft?.institution_id).toBe(institutionId);
    counsellorId = draft!.id;

    const { data: completed, error: completeError } = await staff!
      .from("admission_counsellor_discussions")
      .update({
        status: "COMPLETED",
        recommendation: "Proceed to selection",
        next_action_notes: "Record SELECTED if panel agrees",
        discussed_by: actorUserId,
        discussed_at: new Date().toISOString(),
        updated_by: actorUserId,
      })
      .eq("id", counsellorId)
      .eq("institution_id", institutionId)
      .select("id, status")
      .single();
    expect(completeError).toBeNull();
    expect(completed?.status).toBe("COMPLETED");

    const { data: feeDraft, error: feeError } = await staff!
      .from("admission_fee_discussions")
      .insert({
        institution_id: institutionId,
        application_id: applicationId,
        status: "DRAFT",
        proposed_amount: 125000,
        currency_code: "INR",
        remarks: "QA authenticated R4 draft",
        created_by: actorUserId,
        updated_by: actorUserId,
      })
      .select("id, status, institution_id")
      .single();
    expect(feeError).toBeNull();
    expect(feeDraft?.status).toBe("DRAFT");
    feeId = feeDraft!.id;

    const { data: feeAgreed, error: agreeError } = await staff!
      .from("admission_fee_discussions")
      .update({
        status: "COMPLETED",
        agreed_amount: 120000,
        discussed_by: actorUserId,
        discussed_at: new Date().toISOString(),
        remarks: "QA authenticated R4 agreed",
        updated_by: actorUserId,
      })
      .eq("id", feeId)
      .eq("institution_id", institutionId)
      .select("id, status, agreed_amount")
      .single();
    expect(agreeError).toBeNull();
    expect(feeAgreed?.status).toBe("COMPLETED");

    const { data: readBack, error: readError } = await staff!
      .from("admission_counsellor_discussions")
      .select("id")
      .eq("id", counsellorId);
    expect(readError).toBeNull();
    expect((readBack ?? []).map((r) => r.id)).toEqual([counsellorId]);
  }, 120_000);

  it("unauthorised student cannot read or write R3/R4 discussion rows", async () => {
    expect(counsellorId && feeId).toBeTruthy();
    const student = await signInAs("DEV_ACADEMICS_STUDENT_EMAIL", "DEV_ACADEMICS_STUDENT_PASSWORD");
    expect(student, "unauthorised student identity required").toBeTruthy();

    const counsellor = await student!
      .from("admission_counsellor_discussions")
      .select("id")
      .eq("id", counsellorId!);
    expect(counsellor.error).toBeNull();
    expect(counsellor.data ?? []).toEqual([]);

    const fees = await student!.from("admission_fee_discussions").select("id").eq("id", feeId!);
    expect(fees.error).toBeNull();
    expect(fees.data ?? []).toEqual([]);

    const insertDenied = await student!.from("admission_counsellor_discussions").insert({
      institution_id: institutionId,
      application_id: applicationId,
      status: "DRAFT",
      remarks: "should fail",
    });
    expect(insertDenied.error).toBeTruthy();
  }, 60_000);

  it("reconciles Process Queue counts with Applications current-round membership", async () => {
    const snapshots = await loadSnapshotsForReconcile(admin, institutionId);
    const queueCounts = countBusinessQueueFromSnapshots(snapshots.values());

    for (const stage of BUSINESS_QUEUE_STAGE_ORDER) {
      if (stage.key === "HANDOVER") continue;
      const roundId = stage.roundId as AdmissionBusinessRoundId;
      let matching = 0;
      for (const snap of snapshots.values()) {
        if (!isBusinessQueuePending(snap, roundId)) continue;
        expect(getCurrentBusinessRound(snap)).toBe(roundId);
        matching += 1;
      }
      expect(matching, stage.label).toBe(queueCounts[stage.key] ?? 0);
      console.log(`queue_reconcile ${stage.key} dashboard=${queueCounts[stage.key]} applications=${matching}`);
    }
  }, 180_000);
});
