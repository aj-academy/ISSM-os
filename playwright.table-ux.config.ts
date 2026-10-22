import { defineConfig, devices } from "@playwright/test";
import {
  ISOLATED_DEV_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
} from "./scripts/lib/isolated-dev-write-target.mjs";
import { loadLocalEnv } from "./tests/helpers/load-local-env";

loadLocalEnv();

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const databaseUrl = process.env.SUPABASE_DB_URL ?? "";
if (supabaseUrl.trim() || databaseUrl.trim()) {
  assertIsolatedDevDatabaseWrite({
    verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
    targets: [supabaseUrl, databaseUrl].filter((value) => value.trim() !== ""),
  });
}

const port = Number(process.env.ISSM_PLAYWRIGHT_PORT ?? 3015);
// Match Next.js "Local" host so auth cookies stick (localhost ≠ 127.0.0.1).
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  retries: 0,
  timeout: 600_000,
  reporter: [["list"]],
  use: {
    baseURL,
    trace: "off",
    video: "off",
  },
  // Reuse the manually started webpack server (Turbopack breaks on worktree junction).
  webServer: undefined,
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
