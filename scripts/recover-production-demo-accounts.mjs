/**
 * Explicit production demo-account password recovery.
 *
 * This is the only identity script allowed to name the production project,
 * and it still does nothing unless the operator confirms that project and
 * repeats the exact synthetic account list.
 *
 *   CONFIRM_PRODUCTION_ACCOUNT_RECOVERY=ulfpefapjpglqrqbmgxp \
 *     node scripts/recover-production-demo-accounts.mjs \
 *     --allow academics-admin-ui@issm.test \
 *     --account academics-admin-ui@issm.test
 *
 * Add --execute only for a real recovery. Without it, the command stops
 * before reading secrets or contacting Auth. Passwords are never printed.
 */
import { evaluateProductionAccountRecovery } from "./lib/production-identity-guard.mjs";

function flagValues(flag) {
  const values = [];
  for (let index = 0; index < process.argv.length; index += 1) {
    if (process.argv[index] === flag && process.argv[index + 1]) values.push(process.argv[index + 1]);
  }
  return values;
}

let emails;
try {
  emails = evaluateProductionAccountRecovery({
    confirmation: process.env.CONFIRM_PRODUCTION_ACCOUNT_RECOVERY ?? "",
    allowlist: flagValues("--allow"),
    requested: flagValues("--account"),
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : "refused: production recovery");
  process.exit(1);
}

if (!process.argv.includes("--execute")) {
  console.log("recovery_status=AUTHORIZED_NOT_EXECUTED");
  console.log("account_count=" + emails.length);
  process.exit(0);
}

console.error(
  "refused: --execute is not wired to Auth in this change. Authorize the account list, then perform the password update through the reviewed recovery procedure.",
);
process.exit(1);
