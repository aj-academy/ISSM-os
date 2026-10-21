/**
 * Local validation of the regenerated Gate A plan. Does not connect to production.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";

const expected = "81ec5377ebe4550c63b98a3031c6d1b0c53708cca672ab48f662c94bebb28c14";
const lf = (text) =>
  createHash("sha256").update(String(text).replace(/\r\n/g, "\n")).digest("hex");

const copy = readFileSync(
  "scripts/data-protection/wave1-gate-a-plan/source-file-copy.sql",
  "utf8",
);
const main = execSync(
  "git show origin/main:supabase/migrations/20261016190000_data_protection_document_recovery.sql",
  { encoding: "utf8" },
);
const apply = readFileSync(
  "scripts/data-protection/wave1-gate-a-plan/issm-apply-20261016190000.sql",
  "utf8",
);
const binding = readFileSync(
  "scripts/data-protection/wave1-gate-a-plan/snapshot-binding.json",
  "utf8",
);
const required = [
  "public.data_protection_begin_document_quarantine(uuid, text, text, text)",
  "public.data_protection_finalize_document_quarantine(uuid, text, text, bigint, text, text, text)",
  "public.data_protection_finalize_document_restore(uuid, uuid, text)",
  "public.data_protection_mark_document_recovery_failed(uuid, text, text, boolean)",
  "public.data_protection_write_document_audit(uuid, uuid, text, text, uuid, jsonb, text, text)",
];
const missing = required.filter((signature) => !apply.includes(signature));
const out = {
  copy_sha_ok: lf(copy) === expected,
  origin_main_sha_ok: lf(main) === expected,
  body_unchanged: copy.replace(/\r\n/g, "\n") === main.replace(/\r\n/g, "\n"),
  missing_signatures: missing,
  wrong_begin_signature:
    apply.includes("begin_document_quarantine(uuid,uuid,text,text)") ||
    apply.includes("begin_document_quarantine(uuid, uuid, text, text)"),
  begin_count: (apply.match(/^begin;$/gm) || []).length,
  commit_count: (apply.match(/^commit;$/gm) || []).length,
  public_checks: (apply.match(/has_function_privilege\('public'/g) || []).length,
  anon_checks: (apply.match(/has_function_privilege\('anon'/g) || []).length,
  authenticated_checks: (apply.match(/has_function_privilege\('authenticated'/g) || []).length,
  fingerprint_drift: apply.includes("fingerprint_drift"),
  history_lock: apply.includes("share row exclusive"),
  only_gate_a_version: !/2026101[7-9]|2026102[0-3]/.test(apply),
  project_ref: binding.includes("ulfpefapjpglqrqbmgxp"),
  account_mutation: /auth\.users|refresh_tokens|banned_until|alter\s+table\s+public\.users/i.test(
    apply,
  ),
};
const ok =
  out.copy_sha_ok &&
  out.origin_main_sha_ok &&
  out.body_unchanged &&
  missing.length === 0 &&
  !out.wrong_begin_signature &&
  out.begin_count === 1 &&
  out.commit_count === 1 &&
  out.public_checks === 5 &&
  out.anon_checks === 5 &&
  out.authenticated_checks === 5 &&
  out.fingerprint_drift &&
  out.history_lock &&
  out.only_gate_a_version &&
  out.project_ref &&
  !out.account_mutation;
console.log(JSON.stringify({ status: ok ? "PASS" : "FAIL", ...out }, null, 2));
process.exit(ok ? 0 : 1);
