/**
 * Fail-closed preflight check for launching ISSM Next.js locally against QA Supabase.
 * Refuses Production .env.local fallback values, missing QA runtime keys, Management PAT misuse,
 * and live messaging/payment credentials. Never prints secrets.
 */
import { buildSafeQaChildEnv } from "./lib/qa-runtime-guard.mjs";

const port = process.env.ISSM_QA_APP_PORT || "3015";
const result = buildSafeQaChildEnv({
  root: process.cwd(),
  baseEnv: process.env,
  port,
});

console.log(
  JSON.stringify(
    {
      ok: result.ok,
      qaRef: result.qaRef,
      urlRef: result.urlRef,
      loadedFiles: result.loadedFiles,
      shadowedLocalKeyCount: result.shadowedLocalKeyCount,
      missingCredentials: result.missingCredentials,
      reasons: result.reasons,
    },
    null,
    2,
  ),
);

if (!result.ok) {
  process.exit(1);
}

