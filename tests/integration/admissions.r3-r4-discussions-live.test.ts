/**
 * Live DEV smoke: R3 counsellor + R4 fee discussion persistence + FORCE RLS.
 * Uses service role against DEV. Cleans up rows it creates.
 */
import { afterAll, describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const PROJECT_REF = "ulfpefapjpglqrqbmgxp";

function loadEnvLocal() {
  const envPath = path.resolve(".env.local");
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const key = line.slice(0, i).trim();
    const value = line.slice(i + 1).replace(/^['"]|['"]$/g, "");
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvLocal();

function liveReady() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const secret = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  return url.includes(PROJECT_REF) && secret.length > 0;
}

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY)!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

describe.skipIf(!liveReady())("live R3/R4 discussion persistence", () => {
  const admin = adminClient();
  let applicationId = "";
  let institutionId = "";
  let counsellorId: string | null = null;
  let feeId: string | null = null;
  let actorUserId: string | null = null;

  afterAll(async () => {
    if (feeId) await admin.from("admission_fee_discussions").delete().eq("id", feeId);
    if (counsellorId) await admin.from("admission_counsellor_discussions").delete().eq("id", counsellorId);
  });

  it("tables exist with rows queryable", async () => {
    for (const table of ["admission_counsellor_discussions", "admission_fee_discussions"]) {
      const { error } = await admin.from(table).select("id", { count: "exact", head: true });
      expect(error, table).toBeNull();
    }
  });

  it("creates DRAFT→COMPLETED counsellor discussion then fee discussion on a submitted application", async () => {
    const { data: institution } = await admin.from("institutions").select("id").limit(1).maybeSingle();
    expect(institution?.id).toBeTruthy();
    institutionId = institution!.id;

    const { data: user } = await admin
      .from("users")
      .select("id")
      .eq("institution_id", institutionId)
      .limit(1)
      .maybeSingle();
    actorUserId = user?.id ?? null;

    const { data: app } = await admin
      .from("admission_applications")
      .select("id, institution_id, status")
      .eq("institution_id", institutionId)
      .eq("status", "SUBMITTED")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!app?.id) {
      console.warn("SKIP live R3/R4 write: no SUBMITTED application in DEV");
      return;
    }
    applicationId = app.id;

    // Clear any prior QA rows for this application so the unique index is free.
    await admin.from("admission_fee_discussions").delete().eq("application_id", applicationId);
    await admin.from("admission_counsellor_discussions").delete().eq("application_id", applicationId);

    const { data: draft, error: draftError } = await admin
      .from("admission_counsellor_discussions")
      .insert({
        institution_id: institutionId,
        application_id: applicationId,
        status: "DRAFT",
        interest_level: "HIGH",
        remarks: "QA live R3 draft",
        created_by: actorUserId,
        updated_by: actorUserId,
      })
      .select("id, status, application_id, institution_id")
      .single();
    expect(draftError).toBeNull();
    expect(draft?.status).toBe("DRAFT");
    expect(draft?.application_id).toBe(applicationId);
    expect(draft?.institution_id).toBe(institutionId);
    counsellorId = draft!.id;

    const { data: completed, error: completeError } = await admin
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
      .select("id, status, recommendation, discussed_at")
      .single();
    expect(completeError).toBeNull();
    expect(completed?.status).toBe("COMPLETED");
    expect(completed?.recommendation).toMatch(/selection/i);
    expect(completed?.discussed_at).toBeTruthy();

    const { data: feeDraft, error: feeError } = await admin
      .from("admission_fee_discussions")
      .insert({
        institution_id: institutionId,
        application_id: applicationId,
        status: "DRAFT",
        proposed_amount: 125000,
        currency_code: "INR",
        remarks: "QA live R4 draft",
        created_by: actorUserId,
        updated_by: actorUserId,
      })
      .select("id, status, proposed_amount, application_id, institution_id")
      .single();
    expect(feeError).toBeNull();
    expect(feeDraft?.status).toBe("DRAFT");
    expect(Number(feeDraft?.proposed_amount)).toBe(125000);
    feeId = feeDraft!.id;

    const { data: feeAgreed, error: agreeError } = await admin
      .from("admission_fee_discussions")
      .update({
        status: "COMPLETED",
        agreed_amount: 120000,
        discussed_by: actorUserId,
        discussed_at: new Date().toISOString(),
        remarks: "QA live R4 agreed",
        updated_by: actorUserId,
      })
      .eq("id", feeId)
      .eq("institution_id", institutionId)
      .select("id, status, agreed_amount")
      .single();
    expect(agreeError).toBeNull();
    expect(feeAgreed?.status).toBe("COMPLETED");
    expect(Number(feeAgreed?.agreed_amount)).toBe(120000);
  }, 120_000);

  it("student identity cannot read counsellor/fee discussion rows (RLS)", async () => {
    if (!counsellorId || !feeId) return;
    const email = process.env.E2E_STUDENT_A_EMAIL;
    const password = process.env.E2E_STUDENT_A_PASSWORD;
    const publishable =
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!email || !password || !publishable) {
      console.warn("SKIP student RLS: identity not configured");
      return;
    }
    const student = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, publishable, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: authError } = await student.auth.signInWithPassword({ email, password });
    if (authError) {
      console.warn(`SKIP student RLS: sign-in failed (${authError.code ?? "auth"})`);
      return;
    }

    const counsellor = await student
      .from("admission_counsellor_discussions")
      .select("id")
      .eq("id", counsellorId);
    expect(counsellor.error).toBeNull();
    expect(counsellor.data ?? []).toEqual([]);

    const fees = await student.from("admission_fee_discussions").select("id").eq("id", feeId);
    expect(fees.error).toBeNull();
    expect(fees.data ?? []).toEqual([]);
  }, 60_000);
});
