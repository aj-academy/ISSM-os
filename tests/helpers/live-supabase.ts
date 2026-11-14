import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  ISOLATED_DEV_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
  isolatedDevDatabaseWriteAllowed,
} from "../../scripts/lib/isolated-dev-write-target.mjs";

export const LIVE_IDENTITY_KEYS = [
  "superAdmin",
  "coordinatorProgrammeA",
  "coordinatorProgrammeB",
  "facultyA",
  "facultyB",
  "studentA",
  "studentB",
  "inactiveStudent",
] as const;

export type LiveIdentityKey = (typeof LIVE_IDENTITY_KEYS)[number];

const IDENTITY_ENV: Record<LiveIdentityKey, { email: string[]; password: string[] }> = {
  superAdmin: {
    email: ["SECURITY_E2E_GSA_EMAIL", "DEV_GSA_EMAIL", "E2E_SUPER_ADMIN_EMAIL", "E2E_GLOBAL_SUPER_ADMIN_EMAIL"],
    password: [
      "SECURITY_E2E_GSA_PASSWORD",
      "DEV_GSA_PASSWORD",
      "E2E_SUPER_ADMIN_PASSWORD",
      "E2E_GLOBAL_SUPER_ADMIN_PASSWORD",
    ],
  },
  coordinatorProgrammeA: {
    email: ["SECURITY_E2E_COORDINATOR_A_EMAIL", "E2E_COORDINATOR_A_EMAIL"],
    password: ["SECURITY_E2E_COORDINATOR_A_PASSWORD", "E2E_COORDINATOR_A_PASSWORD"],
  },
  coordinatorProgrammeB: {
    email: ["SECURITY_E2E_COORDINATOR_B_EMAIL", "E2E_COORDINATOR_B_EMAIL"],
    password: ["SECURITY_E2E_COORDINATOR_B_PASSWORD", "E2E_COORDINATOR_B_PASSWORD"],
  },
  facultyA: {
    email: ["SECURITY_E2E_FACULTY_A_EMAIL", "E2E_FACULTY_A_EMAIL", "E2E_FACULTY_EMAIL"],
    password: ["SECURITY_E2E_FACULTY_A_PASSWORD", "E2E_FACULTY_A_PASSWORD", "E2E_FACULTY_PASSWORD"],
  },
  facultyB: {
    email: ["SECURITY_E2E_FACULTY_B_EMAIL", "E2E_FACULTY_B_EMAIL"],
    password: ["SECURITY_E2E_FACULTY_B_PASSWORD", "E2E_FACULTY_B_PASSWORD"],
  },
  studentA: {
    email: ["SECURITY_E2E_STUDENT_A_EMAIL", "E2E_STUDENT_A_EMAIL", "E2E_STUDENT_EMAIL"],
    password: ["SECURITY_E2E_STUDENT_A_PASSWORD", "E2E_STUDENT_A_PASSWORD", "E2E_STUDENT_PASSWORD"],
  },
  studentB: {
    email: ["SECURITY_E2E_STUDENT_B_EMAIL", "E2E_STUDENT_B_EMAIL"],
    password: ["SECURITY_E2E_STUDENT_B_PASSWORD", "E2E_STUDENT_B_PASSWORD"],
  },
  inactiveStudent: {
    email: ["SECURITY_E2E_INACTIVE_STUDENT_EMAIL", "E2E_INACTIVE_STUDENT_EMAIL"],
    password: ["SECURITY_E2E_INACTIVE_STUDENT_PASSWORD", "E2E_INACTIVE_STUDENT_PASSWORD"],
  },
};

function firstEnv(names: string[]) {
  for (const name of names) {
    const value = process.env[name];
    if (value && value.length > 0) {
      return value;
    }
  }
  return "";
}

function connectionTargets() {
  return [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_DB_URL].filter(
    (value): value is string => typeof value === "string" && value.trim() !== "",
  );
}

function assertLiveDatabaseTarget() {
  assertIsolatedDevDatabaseWrite({
    verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
    targets: connectionTargets(),
  });
}

export function liveSupabaseConfigured() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
  const secret = process.env.SUPABASE_SECRET_KEY ?? "";
  return (
    url.startsWith("https://") &&
    publishable.length > 0 &&
    secret.length > 0 &&
    isolatedDevDatabaseWriteAllowed(connectionTargets())
  );
}

export function liveIdentityConfigured(key: LiveIdentityKey) {
  const spec = IDENTITY_ENV[key];
  return firstEnv(spec.email).length > 0 && firstEnv(spec.password).length > 0;
}

/**
 * SECURITY_E2E_* identities belong to the dedicated multi-institution security
 * lab, not the admissions QA project alone. Require an explicit opt-in so
 * leftover credentials in `.env.identities.local` cannot mark the suite
 * "configured" against the wrong Supabase project (which yields 55 false
 * invalid_credentials failures).
 *
 * Set ISSM_LIVE_SECURITY_LAB=1 only when NEXT_PUBLIC_SUPABASE_URL points at the
 * lab that actually hosts those users. This is fail-closed targeting, not a
 * product-test mute.
 */
export function liveSecurityLabOptIn() {
  const flag = String(process.env.ISSM_LIVE_SECURITY_LAB ?? "")
    .trim()
    .toLowerCase();
  return flag === "1" || flag === "true" || flag === "yes";
}

export function liveIdentitiesConfigured() {
  return (
    liveSecurityLabOptIn() &&
    liveSupabaseConfigured() &&
    LIVE_IDENTITY_KEYS.every(liveIdentityConfigured)
  );
}

export function identityCredentials(key: LiveIdentityKey) {
  const spec = IDENTITY_ENV[key];
  return { email: firstEnv(spec.email), password: firstEnv(spec.password) };
}

const signedInClients = new Map<LiveIdentityKey, Promise<SupabaseClient>>();

export function createLiveUserClient() {
  assertLiveDatabaseTarget();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function createLivePrivilegedClient() {
  assertLiveDatabaseTarget();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SECRET_KEY ?? "";
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("apikey", key);
        if (!headers.get("Authorization")) {
          headers.set("Authorization", `Bearer ${key}`);
        }
        return fetch(input, { ...init, headers });
      },
    },
  });
}

export async function signInIdentity(key: LiveIdentityKey): Promise<SupabaseClient> {
  const existing = signedInClients.get(key);
  if (existing) {
    return existing;
  }
  const pending = (async () => {
    const client = createLiveUserClient();
    const { email, password } = identityCredentials(key);
    if (!email || !password) {
      throw new Error(`Live sign-in failed for ${key}: credentials missing in env`);
    }
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error) {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
      const ref = (url.match(/https:\/\/([a-z0-9]{20})\.supabase/) || [])[1] || "unknown";
      throw new Error(
        `Live sign-in failed for ${key} on project ${ref}: ${error.message}` +
          ` (code=${error.code ?? "n/a"}). Confirm ISSM_LIVE_SECURITY_LAB=1 and that` +
          ` SECURITY_E2E_* users exist on this project — admissions QA alone is not the security lab.`,
      );
    }
    return client;
  })();
  signedInClients.set(key, pending);
  try {
    return await pending;
  } catch (error) {
    signedInClients.delete(key);
    throw error;
  }
}

export async function signInAndUserId(key: LiveIdentityKey) {
  const client = await signInIdentity(key);
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) {
    throw new Error(`Live session missing for ${key}`);
  }
  return { client, userId: data.user.id };
}

export const EXPECTED_TABLES = [
  "institutions",
  "users",
  "roles",
  "user_roles",
  "user_role_scopes",
  "user_module_access",
  "app_settings",
  "audit_logs",
  "programmes",
  "academic_years",
  "batches",
  "semesters",
  "sections",
  "subjects",
  "specializations",
  "student_profiles",
  "faculty_profiles",
  "import_jobs",
  "import_job_rows",
  "student_academic_enrolments",
  "faculty_assignments",
  "timetable_entries",
  "timetable_exceptions",
  "notification_events",
  "notifications",
  "email_deliveries",
  "notification_operations",
] as const;

export const TEST_CODES = {
  programmeA: "TEST_PA",
  programmeB: "TEST_PB",
  year: "TEST_YEAR_2026",
  batchA: "TEST_BATCH_A",
  batchB: "TEST_BATCH_B",
  semester: "TEST_SEMESTER_1",
  sectionA: "TEST_SECTION_A",
  sectionB: "TEST_SECTION_B",
  subjectA: "TEST_SUBJECT_A",
  subjectB: "TEST_SUBJECT_B",
} as const;

async function requireRow<T extends { id: string }>(
  result: { data: T | null; error: { message: string } | null },
  label: string,
) {
  if (result.error || !result.data) {
    throw new Error(`Missing TEST fixture: ${label}`);
  }
  return result.data;
}

let fixturesPromise: ReturnType<typeof loadTestFixturesOnce> | null = null;

export function resetTestFixtures() {
  fixturesPromise = null;
}

export async function loadTestFixtures() {
  if (!fixturesPromise) {
    fixturesPromise = loadTestFixturesOnce();
  }
  try {
    return await fixturesPromise;
  } catch (error) {
    fixturesPromise = null;
    throw error;
  }
}

async function loadTestFixturesOnce() {
  const admin = await signInIdentity("superAdmin");
  const programmeA = await requireRow(
    await admin.from("programmes").select("id").eq("code", TEST_CODES.programmeA).maybeSingle(),
    "programmeA",
  );
  const programmeB = await requireRow(
    await admin.from("programmes").select("id").eq("code", TEST_CODES.programmeB).maybeSingle(),
    "programmeB",
  );
  const studentA = await requireRow(
    await admin.from("student_profiles").select("id, user_id").eq("register_number", "TEST-STU-A").maybeSingle(),
    "studentA",
  );
  const studentB = await requireRow(
    await admin.from("student_profiles").select("id, user_id").eq("register_number", "TEST-STU-B").maybeSingle(),
    "studentB",
  );
  const facultyA = await requireRow(
    await admin.from("faculty_profiles").select("id, user_id").eq("employee_id", "TEST-FAC-A").maybeSingle(),
    "facultyA",
  );
  const facultyB = await requireRow(
    await admin.from("faculty_profiles").select("id, user_id").eq("employee_id", "TEST-FAC-B").maybeSingle(),
    "facultyB",
  );
  const subjectA = await requireRow(
    await admin.from("subjects").select("id").eq("code", TEST_CODES.subjectA).maybeSingle(),
    "subjectA",
  );
  const subjectB = await requireRow(
    await admin.from("subjects").select("id").eq("code", TEST_CODES.subjectB).maybeSingle(),
    "subjectB",
  );
  // Scope to TEST_* subjects so incidental DEV UI assignments do not break maybeSingle().
  const assignmentA = await requireRow(
    await admin
      .from("faculty_assignments")
      .select("id, programme_id, batch_id, semester_id, section_id, subject_id")
      .eq("faculty_profile_id", facultyA.id)
      .eq("subject_id", subjectA.id)
      .eq("status", "ACTIVE")
      .maybeSingle(),
    "assignmentA",
  );
  const assignmentB = await requireRow(
    await admin
      .from("faculty_assignments")
      .select("id, programme_id, batch_id, semester_id, section_id, subject_id")
      .eq("faculty_profile_id", facultyB.id)
      .eq("subject_id", subjectB.id)
      .eq("status", "ACTIVE")
      .maybeSingle(),
    "assignmentB",
  );
  const enrolmentA = await requireRow(
    await admin
      .from("student_academic_enrolments")
      .select("id, programme_id, section_id")
      .eq("student_profile_id", studentA.id)
      .eq("status", "ACTIVE")
      .maybeSingle(),
    "enrolmentA",
  );
  const enrolmentB = await requireRow(
    await admin
      .from("student_academic_enrolments")
      .select("id, programme_id, section_id")
      .eq("student_profile_id", studentB.id)
      .eq("status", "ACTIVE")
      .maybeSingle(),
    "enrolmentB",
  );
  return {
    admin,
    programmeA,
    programmeB,
    studentA: studentA as { id: string; user_id: string },
    studentB: studentB as { id: string; user_id: string },
    facultyA: facultyA as { id: string; user_id: string },
    facultyB: facultyB as { id: string; user_id: string },
    assignmentA: assignmentA as {
      id: string;
      programme_id: string;
      batch_id: string;
      semester_id: string;
      section_id: string;
      subject_id: string;
    },
    assignmentB: assignmentB as {
      id: string;
      programme_id: string;
      batch_id: string;
      semester_id: string;
      section_id: string;
      subject_id: string;
    },
    enrolmentA: enrolmentA as { id: string; programme_id: string; section_id: string },
    enrolmentB: enrolmentB as { id: string; programme_id: string; section_id: string },
  };
}
