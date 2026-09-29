/**
 * Seed minimal DEV Admissions UAT funnel data (idempotent).
 *
 * Usage:
 *   node scripts/seed-admissions-uat-data.mjs
 *
 * Requires pending Admissions migrations to be applied first
 * (canonical tables are admission_* singular). Refuses production project.
 *
 * Does not print secrets. Safe to re-run (tagged DEV-UAT rows).
 */
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const PROJECT_REF = "ulfpefapjpglqrqbmgxp";
const TAG = "DEV-UAT";
const ROOT = process.cwd();

function loadEnvFile(file) {
  const map = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

function assertDevProject(url) {
  const host = new URL(url).host;
  if (host.includes(PROJECT_REF)) return;
  if (process.env.ISSM_ALLOW_DEV_PROVISION === "1") return;
  throw new Error(`refused: DEV project only (${PROJECT_REF})`);
}

async function tableExists(admin, name) {
  const { error } = await admin.from(name).select("*", { head: true, count: "exact" }).limit(1);
  if (!error) return true;
  const code = String(error.code || "");
  const msg = String(error.message || "");
  if (code === "PGRST205" || /schema cache|Could not find the table|does not exist/i.test(msg)) {
    return false;
  }
  throw new Error(`${name}: ${code} ${msg}`);
}

async function requireTables(admin, names) {
  const missing = [];
  for (const name of names) {
    if (!(await tableExists(admin, name))) missing.push(name);
  }
  if (missing.length) {
    throw new Error(
      `missing tables (apply Admissions migrations first): ${missing.join(", ")}`,
    );
  }
}

async function userIdByEmail(admin, email) {
  const { data, error } = await admin.from("users").select("id").eq("email", email).maybeSingle();
  if (error) throw error;
  return data?.id ?? null;
}

async function main() {
  const env = {
    ...loadEnvFile(path.join(ROOT, ".env")),
    ...loadEnvFile(path.join(ROOT, ".env.local")),
    ...loadEnvFile(path.join(ROOT, ".env.identities.local")),
  };
  assertDevProject(env.NEXT_PUBLIC_SUPABASE_URL);
  const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  await requireTables(admin, [
    "admission_cycles",
    "admission_intakes",
    "admission_program_offerings",
    "admission_leads",
    "admission_lead_followups",
    "admission_lead_calls",
    "admission_crm_tasks",
    "admission_applicants",
    "admission_applications",
  ]);

  const { data: institution } = await admin.from("institutions").select("id").limit(1).maybeSingle();
  if (!institution?.id) throw new Error("no institution");
  const institutionId = institution.id;

  const counsellorId = await userIdByEmail(admin, "admissions-counsellor-ui@issm.test");
  const managerId = await userIdByEmail(admin, "admissions-manager-ui@issm.test");
  const officerId = await userIdByEmail(admin, "admissions-officer-ui@issm.test");
  const actorId = managerId || officerId || counsellorId;
  if (!actorId) throw new Error("provision Admissions UAT identities first");

  const { data: programme } = await admin
    .from("programmes")
    .select("id, code, name")
    .eq("institution_id", institutionId)
    .limit(1)
    .maybeSingle();
  if (!programme?.id) throw new Error("no programme");

  // Cycle
  let { data: cycle } = await admin
    .from("admission_cycles")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("code", `${TAG}-2026`)
    .maybeSingle();
  if (!cycle?.id) {
    const { data, error } = await admin
      .from("admission_cycles")
      .insert({
        institution_id: institutionId,
        code: `${TAG}-2026`,
        name: `${TAG} Cycle 2026`,
        status: "OPEN",
        created_by: actorId,
        updated_by: actorId,
      })
      .select("id")
      .single();
    if (error) throw error;
    cycle = data;
  }

  // Intake
  let { data: intake } = await admin
    .from("admission_intakes")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("code", `${TAG}-INT-1`)
    .maybeSingle();
  if (!intake?.id) {
    const { data, error } = await admin
      .from("admission_intakes")
      .insert({
        institution_id: institutionId,
        cycle_id: cycle.id,
        code: `${TAG}-INT-1`,
        name: `${TAG} Intake 1`,
        status: "OPEN",
        created_by: actorId,
        updated_by: actorId,
      })
      .select("id")
      .single();
    if (error) throw error;
    intake = data;
  }

  // Offering
  let { data: offering } = await admin
    .from("admission_program_offerings")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("programme_id", programme.id)
    .eq("intake_id", intake.id)
    .maybeSingle();
  if (!offering?.id) {
    const { data, error } = await admin
      .from("admission_program_offerings")
      .insert({
        institution_id: institutionId,
        programme_id: programme.id,
        intake_id: intake.id,
        cycle_id: cycle.id,
        status: "OPEN",
        created_by: actorId,
        updated_by: actorId,
      })
      .select("id")
      .single();
    if (error) {
      // Column set may vary — try minimal insert next
      console.error(`offering_insert_hint=${error.message}`);
      throw error;
    }
    offering = data;
  }

  const leadSpecs = [
    {
      key: "LEAD-A",
      full_name: `${TAG} Lead Alpha`,
      mobile: "9000000001",
      email: "uat-lead-alpha@issm.test",
      status: "NEW",
      assigned: counsellorId,
    },
    {
      key: "LEAD-B",
      full_name: `${TAG} Lead Beta`,
      mobile: "9000000002",
      email: "uat-lead-beta@issm.test",
      status: "CONTACTED",
      assigned: counsellorId,
    },
    {
      key: "LEAD-C",
      full_name: `${TAG} Lead Gamma`,
      mobile: "9000000003",
      email: "uat-lead-gamma@issm.test",
      status: "QUALIFIED",
      assigned: managerId || counsellorId,
    },
  ];

  const leadIds = {};
  for (const spec of leadSpecs) {
    let { data: lead } = await admin
      .from("admission_leads")
      .select("id, lead_number")
      .eq("institution_id", institutionId)
      .eq("email", spec.email)
      .maybeSingle();
    if (!lead?.id) {
      const { data, error } = await admin
        .from("admission_leads")
        .insert({
          institution_id: institutionId,
          full_name: spec.full_name,
          mobile: spec.mobile,
          email: spec.email,
          status: spec.status,
          source: "MANUAL_IMPORT",
          programme_id: programme.id,
          assigned_to_user_id: spec.assigned,
          created_by: actorId,
          updated_by: actorId,
        })
        .select("id, lead_number")
        .single();
      if (error) throw error;
      lead = data;
    }
    leadIds[spec.key] = lead;
    console.log(`lead=${spec.key} id=${lead.id} number=${lead.lead_number || "n/a"}`);
  }

  // Follow-up / call / task on Lead A
  const leadA = leadIds["LEAD-A"].id;
  const dueSoon = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const overdue = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  await admin.from("admission_lead_followups").upsert(
    {
      institution_id: institutionId,
      lead_id: leadA,
      status: "OPEN",
      due_at: overdue,
      notes: `${TAG} overdue follow-up`,
      created_by: actorId,
      updated_by: actorId,
    },
    { onConflict: "id", ignoreDuplicates: true },
  ).then(() => null).catch(() => null);

  // Prefer insert-if-missing by notes tag
  {
    const { data: existing } = await admin
      .from("admission_lead_followups")
      .select("id")
      .eq("lead_id", leadA)
      .ilike("notes", `${TAG}%`)
      .limit(1);
    if (!existing?.length) {
      const { error } = await admin.from("admission_lead_followups").insert({
        institution_id: institutionId,
        lead_id: leadA,
        status: "OPEN",
        due_at: overdue,
        notes: `${TAG} overdue follow-up`,
        created_by: actorId,
        updated_by: actorId,
      });
      if (error) console.log(`followup_warn=${error.message}`);
      else console.log("followup=created");
    } else console.log("followup=exists");
  }

  {
    const { data: existing } = await admin
      .from("admission_lead_calls")
      .select("id")
      .eq("lead_id", leadA)
      .ilike("notes", `${TAG}%`)
      .limit(1);
    if (!existing?.length) {
      const { error } = await admin.from("admission_lead_calls").insert({
        institution_id: institutionId,
        lead_id: leadA,
        outcome: "CONNECTED",
        notes: `${TAG} sample call`,
        called_at: new Date().toISOString(),
        created_by: actorId,
      });
      if (error) console.log(`call_warn=${error.message}`);
      else console.log("call=created");
    } else console.log("call=exists");
  }

  {
    const { data: existing } = await admin
      .from("admission_crm_tasks")
      .select("id")
      .eq("lead_id", leadA)
      .ilike("title", `${TAG}%`)
      .limit(1);
    if (!existing?.length) {
      const { error } = await admin.from("admission_crm_tasks").insert({
        institution_id: institutionId,
        lead_id: leadA,
        title: `${TAG} complete profile`,
        status: "OPEN",
        due_at: dueSoon,
        assigned_to_user_id: counsellorId,
        created_by: actorId,
        updated_by: actorId,
      });
      if (error) console.log(`task_warn=${error.message}`);
      else console.log("task=created");
    } else console.log("task=exists");
  }

  // Applicant + application for Lead C (qualified)
  const leadC = leadIds["LEAD-C"];
  let { data: applicant } = await admin
    .from("admission_applicants")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("email", "uat-lead-gamma@issm.test")
    .maybeSingle();
  if (!applicant?.id) {
    const { data, error } = await admin
      .from("admission_applicants")
      .insert({
        institution_id: institutionId,
        full_name: `${TAG} Lead Gamma`,
        mobile: "9000000003",
        email: "uat-lead-gamma@issm.test",
        created_by: actorId,
        updated_by: actorId,
      })
      .select("id")
      .single();
    if (error) throw error;
    applicant = data;
  }

  let { data: application } = await admin
    .from("admission_applications")
    .select("id, application_number")
    .eq("institution_id", institutionId)
    .eq("applicant_id", applicant.id)
    .maybeSingle();
  if (!application?.id) {
    const { data, error } = await admin
      .from("admission_applications")
      .insert({
        institution_id: institutionId,
        applicant_id: applicant.id,
        programme_id: programme.id,
        intake_id: intake.id,
        cycle_id: cycle.id,
        offering_id: offering.id,
        lead_id: leadC.id,
        status: "SUBMITTED",
        created_by: actorId,
        updated_by: actorId,
      })
      .select("id, application_number")
      .single();
    if (error) throw error;
    application = data;
  }
  console.log(`application=${application.id} number=${application.application_number || "n/a"}`);

  console.log("seed_status=OK");
  console.log(
    "note=Documents/Eligibility/Interviews/Offers/Confirmed seeds require those tables; extend after migrations verify.",
  );
}

main().catch((error) => {
  console.error(`seed_status=FAIL ${error instanceof Error ? error.message : JSON.stringify(error)}`);
  process.exit(1);
});
