/**
 * Refuse a communication test or migration target before any write.
 * Usage: node scripts/check-communication-test-target.mjs <supabase-url-or-project-ref>
 * Does not read .env files and does not connect.
 */
import { assertCommunicationTestTargetRefused } from "./lib/refuse-production-migration-writer.mjs";

const target = process.argv[2] ?? "";
try {
  assertCommunicationTestTargetRefused(target);
} catch (error) {
  console.error(error instanceof Error ? error.message : "refused");
  process.exit(1);
}
console.log("communication test target is not the production project");
