import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { QA_PROJECT_REF, parseEnvContent } from "./qa-runtime-guard.mjs";

export const CANONICAL_QA_IDENTITIES_FILENAME = ".env.qa-identities.local";

export function upsertQaIdentitiesEnvFile(root, updates, options = {}) {
  const targetPath = path.join(root, CANONICAL_QA_IDENTITIES_FILENAME);
  const existing = existsSync(targetPath)
    ? parseEnvContent(readFileSync(targetPath, "utf8"))
    : {};

  const merged = {
    ...existing,
    QA_SUPABASE_PROJECT_REF: QA_PROJECT_REF,
    ...updates,
  };

  const orderedKeys = [
    "QA_SUPABASE_PROJECT_REF",
    "QA_GLOBAL_SUPER_ADMIN_EMAIL",
    "QA_GLOBAL_SUPER_ADMIN_PASSWORD",
    "QA_ADMISSIONS_ADMIN_EMAIL",
    "QA_ADMISSIONS_ADMIN_PASSWORD",
    "QA_ADMISSIONS_MANAGER_EMAIL",
    "QA_ADMISSIONS_MANAGER_PASSWORD",
    "QA_ADMISSIONS_OFFICER_EMAIL",
    "QA_ADMISSIONS_OFFICER_PASSWORD",
    "QA_ADMISSIONS_COUNSELLOR_EMAIL",
    "QA_ADMISSIONS_COUNSELLOR_PASSWORD",
    "QA_APPLICATION_REVIEWER_EMAIL",
    "QA_APPLICATION_REVIEWER_PASSWORD",
    "QA_PANEL_MEMBER_EMAIL",
    "QA_PANEL_MEMBER_PASSWORD",
    "QA_ACADEMICS_ADMIN_EMAIL",
    "QA_ACADEMICS_ADMIN_PASSWORD",
    "QA_COORDINATOR_EMAIL",
    "QA_COORDINATOR_PASSWORD",
    "QA_FACULTY_EMAIL",
    "QA_FACULTY_PASSWORD",
    "QA_CLASS_TEACHER_EMAIL",
    "QA_CLASS_TEACHER_PASSWORD",
    "QA_ACADEMICS_STUDENT_EMAIL",
    "QA_ACADEMICS_STUDENT_PASSWORD",
    "QA_PLACEMENTS_ADMIN_EMAIL",
    "QA_PLACEMENTS_ADMIN_PASSWORD",
    "QA_PLACEMENTS_COORDINATOR_EMAIL",
    "QA_PLACEMENTS_COORDINATOR_PASSWORD",
    "QA_PLACEMENTS_STUDENT_EMAIL",
    "QA_PLACEMENTS_STUDENT_PASSWORD",
  ];

  const seen = new Set();
  const lines = [
    `# Canonical QA-only test identities for Supabase project ${QA_PROJECT_REF} (wfjfqrhrvfxhtehipnwv)`,
    "# Gitignored via .env.*.local — never commit, never use in Production or .env.local.",
    "# Back up verified credentials securely in your password manager.",
  ];

  for (const key of orderedKeys) {
    if (Object.prototype.hasOwnProperty.call(merged, key) && merged[key] !== undefined) {
      lines.push(`${key}=${merged[key]}`);
      seen.add(key);
    }
  }

  for (const [key, value] of Object.entries(merged)) {
    if (!seen.has(key) && value !== undefined) {
      lines.push(`${key}=${value}`);
    }
  }

  if (Array.isArray(options.unrepairedCommentLines) && options.unrepairedCommentLines.length > 0) {
    lines.push("");
    lines.push(...options.unrepairedCommentLines);
  }

  writeFileSync(targetPath, lines.join("\n") + "\n", { encoding: "utf8", mode: 0o600 });
  return targetPath;
}
