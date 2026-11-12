import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

function applyEnvFile(file: string) {
  if (!existsSync(file)) {
    return;
  }

  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) {
      continue;
    }
    const index = trimmed.indexOf("=");
    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

/**
 * Load local env without logging values.
 * Runtime: `.env.local`
 * Review/test identities: `.env.identities.local` (gitignored)
 * Does not override existing process.env.
 * Skips file load on CI — live suites must use describe.skipIf when secrets absent.
 */
export function loadLocalEnv(cwd = process.cwd()) {
  if (process.env.CI === "true" || process.env.GITHUB_ACTIONS === "true") {
    return;
  }
  applyEnvFile(path.resolve(cwd, ".env.local"));
  applyEnvFile(path.resolve(cwd, ".env.identities.local"));
  // Approved non-production QA logins (gitignored). Never overrides existing keys.
  applyEnvFile(path.resolve(cwd, ".env.qa-pr301-logins.local"));
}

loadLocalEnv();
