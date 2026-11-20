import {
  evaluateAccountClassification,
  evaluateFirstRealAdminBootstrap,
  isSyntheticIdentityEmail,
  normalizeIdentityEmail,
  resolveStoredDataClass,
  type AccountClassificationEvidence,
  type DataClass,
} from "@/lib/identity/data-class";

export type KnownQaManifestSource = "PROVISION_MANIFEST" | "SEED_SCRIPT";

/**
 * Exact accounts created by scripts/provision-dev-identities.mjs and
 * scripts/provision-admissions-uat-identities.mjs / scripts/provision-must-campus-qa.mjs.
 */
export const PROVISION_MANIFEST_TEST_EMAILS: readonly string[] = [
  "gsa-ui@issm.test",
  "academics-admin-ui@issm.test",
  "academics-coordinator-ui@issm.test",
  "academics-faculty-ui@issm.test",
  "academics-student-ui@issm.test",
  "admissions-admin-ui@issm.test",
  "admissions-officer-ui@issm.test",
  "placements-admin-ui@issm.test",
  "placements-coordinator-ui@issm.test",
  "placements-student-ui@issm.test",
  "security-gsa@issm.test",
  "security-coordinator-a@issm.test",
  "security-coordinator-b@issm.test",
  "security-faculty-a@issm.test",
  "security-faculty-b@issm.test",
  "security-student-a@issm.test",
  "security-student-b@issm.test",
  "security-inactive-student@issm.test",
  "admissions-counsellor-ui@issm.test",
  "admissions-manager-ui@issm.test",
  "admissions-reviewer-ui@issm.test",
  "admissions-panel-ui@issm.test",
  "must-academics-admin-ui@issm.test",
  "must-academics-coordinator-ui@issm.test",
  "must-academics-faculty-ui@issm.test",
  "must-academics-student-ui@issm.test",
];

/** Exact accounts seeded by scripts/seed-academics-client-review-demo.mjs. */
export const SEED_SCRIPT_TEST_EMAILS: readonly string[] = [
  "ananya.krishnan.demo@issm.example",
  "rahul.menon.demo@issm.example",
  "sneha.nair.demo@issm.example",
  "vikram.iyer.demo@issm.example",
  "meera.joseph.demo@issm.example",
  "arjun.pillai.demo@issm.example",
  "divya.thomas.demo@issm.example",
  "karthik.ramesh.demo@issm.example",
  "lakshmi.devi.demo@issm.example",
  "nikhil.george.demo@issm.example",
  "priya.sebastian.demo@issm.example",
  "sanjay.varma.demo@issm.example",
];

const PROVISION_SET = new Set(PROVISION_MANIFEST_TEST_EMAILS.map(normalizeIdentityEmail));
const SEED_SET = new Set(SEED_SCRIPT_TEST_EMAILS.map(normalizeIdentityEmail));

export type AccountClassificationCandidate = {
  id: string;
  email: string;
  fullName?: string | null;
  status: string;
  dataClass: string | null | undefined;
  globalRoles: readonly string[];
};

export type PlannedUserClassification = {
  userId: string;
  email: string;
  currentClass: DataClass;
  targetClass: DataClass;
  evidence: AccountClassificationEvidence | null;
  category:
    | "TEST_PROVISION_MANIFEST"
    | "TEST_SEED_SCRIPT"
    | "SYNTHETIC_UNMATCHED_KEEP_UNKNOWN"
    | "REAL_GSA_BOOTSTRAP_CANDIDATE"
    | "NON_SYNTHETIC_KEEP_UNKNOWN"
    | "ALREADY_CLASSIFIED";
  reason: string;
};

/**
 * Computes an idempotent, evidence-backed classification plan without guessing
 * REAL/TEST from email patterns alone:
 * - Only verified script manifests promote to TEST.
 * - Unmatched @issm.test and non-synthetic accounts remain UNKNOWN until
 *   explicitly backed by an institutional roster or admin verification.
 */
export function buildEvidenceBasedClassificationPlan(
  users: readonly AccountClassificationCandidate[],
): PlannedUserClassification[] {
  const existingRealGsaCount = users.filter(
    (u) =>
      resolveStoredDataClass(u.dataClass) === "REAL" &&
      u.status === "ACTIVE" &&
      (u.globalRoles.includes("GLOBAL_SUPER_ADMIN") || u.globalRoles.includes("SUPER_ADMIN")),
  ).length;

  let bootstrapCandidatesFound = 0;

  return users.map((user) => {
    const email = normalizeIdentityEmail(user.email);
    const currentClass = resolveStoredDataClass(user.dataClass);

    if (currentClass === "REAL" || currentClass === "TEST") {
      return {
        userId: user.id,
        email,
        currentClass,
        targetClass: currentClass,
        evidence: null,
        category: "ALREADY_CLASSIFIED",
        reason: `Already classified as ${currentClass}; idempotent skip.`,
      };
    }

    if (PROVISION_SET.has(email)) {
      const check = evaluateAccountClassification({
        proposedClass: "TEST",
        evidence: "PROVISION_MANIFEST",
        email,
      });
      if (!check.ok) {
        throw new Error(`Invalid classification for ${email}: ${check.reason}`);
      }
      return {
        userId: user.id,
        email,
        currentClass,
        targetClass: "TEST",
        evidence: "PROVISION_MANIFEST",
        category: "TEST_PROVISION_MANIFEST",
        reason: "Verified member of scripts/provision-dev-identities.mjs or admissions-uat manifest.",
      };
    }

    if (SEED_SET.has(email)) {
      const check = evaluateAccountClassification({
        proposedClass: "TEST",
        evidence: "SEED_SCRIPT",
        email,
      });
      if (!check.ok) {
        throw new Error(`Invalid classification for ${email}: ${check.reason}`);
      }
      return {
        userId: user.id,
        email,
        currentClass,
        targetClass: "TEST",
        evidence: "SEED_SCRIPT",
        category: "TEST_SEED_SCRIPT",
        reason: "Verified member of scripts/seed-academics-client-review-demo.mjs.",
      };
    }

    if (isSyntheticIdentityEmail(email)) {
      return {
        userId: user.id,
        email,
        currentClass,
        targetClass: "UNKNOWN",
        evidence: null,
        category: "SYNTHETIC_UNMATCHED_KEEP_UNKNOWN",
        reason:
          "Synthetic email not matched to verified provision/seed manifest; kept UNKNOWN until explicit provenance.",
      };
    }

    const holdsGsaRole =
      user.globalRoles.includes("GLOBAL_SUPER_ADMIN") ||
      user.globalRoles.includes("SUPER_ADMIN");
    const bootstrapCheck = evaluateFirstRealAdminBootstrap({
      privilegedContext: true,
      existingRealGsaCount: existingRealGsaCount + bootstrapCandidatesFound,
      targetStatus: user.status,
      targetCurrentClass: currentClass,
      targetHasGsaRole: holdsGsaRole,
      targetEmail: email,
      evidence: "INSTITUTIONAL_ROSTER",
      reason: "Initial REAL Global Super Admin institutional roster verification",
    });

    if (bootstrapCheck.ok && bootstrapCandidatesFound === 0) {
      bootstrapCandidatesFound += 1;
      return {
        userId: user.id,
        email,
        currentClass,
        targetClass: "REAL",
        evidence: "INSTITUTIONAL_ROSTER",
        category: "REAL_GSA_BOOTSTRAP_CANDIDATE",
        reason:
          "Eligible for one-time bootstrap_first_real_global_super_admin(...) once institutional owner confirms identity.",
      };
    }

    return {
      userId: user.id,
      email,
      currentClass,
      targetClass: "UNKNOWN",
      evidence: null,
      category: "NON_SYNTHETIC_KEEP_UNKNOWN",
      reason:
        "No automatic REAL promotion without institutional roster or admin verification.",
    };
  });
}

export function extractMigration8TargetTables(migrationSql: string): string[] {
  const start = migrationSql.indexOf("tables text[] := array[");
  const end = migrationSql.indexOf("];", start);
  if (start === -1 || end === -1) return [];
  const slice = migrationSql.slice(start, end);
  return [...slice.matchAll(/'([a-z0-9_]+)'/g)].map((match) => match[1]!);
}
