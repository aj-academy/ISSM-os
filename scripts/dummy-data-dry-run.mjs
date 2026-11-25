/**
 * Read-only guard for the dummy-data manifest.
 * This script never connects and never deletes.
 * Production and shared QA URLs are refused before any query could be built.
 */

const PRODUCTION_REF = "ulfpefapjpglqrqbmgxp";
const SHARED_QA_REF = "wfjfqrhrvfxhtehipnwv";

const args = process.argv.slice(2);
if (args.includes("--execute") || args.includes("--delete") || args.includes("--apply")) {
  console.error("REFUSED: this tool does not delete or apply changes.");
  process.exit(2);
}

const url = `${process.env.SUPABASE_URL ?? ""} ${process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""}`;
if (url.includes(PRODUCTION_REF) || url.includes(SHARED_QA_REF)) {
  console.error("REFUSED: a Production or shared QA URL is loaded. No query was sent.");
  process.exit(2);
}

console.log("DRY_RUN_ONLY");
console.log("PRODUCTION_COUNTS: UNVERIFIED");
console.log("QA_COUNTS: UNVERIFIED");
console.log("DELETIONS_EXECUTED: NONE");
console.log("MANIFEST: docs/audits/DUMMY-DATA-DELETION-MANIFEST-20261116.sql");
process.exit(0);
