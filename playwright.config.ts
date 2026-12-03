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

const port = Number(process.env.ISSM_PLAYWRIGHT_PORT ?? 3000);
const baseURL = process.env.PLAYWRIGHT_BASE_URL || `http://127.0.0.1:${port}`;
const isCi = process.env.CI === "true" || process.env.GITHUB_ACTIONS === "true";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: isCi
          ? `node ./node_modules/next/dist/bin/next start --port ${port} --hostname 127.0.0.1`
          : `node --use-system-ca ./node_modules/next/dist/bin/next dev --turbopack --port ${port}`,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        env: {
          NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --use-system-ca`.trim(),
        },
      },
  projects: [
    {
      name: "chromium",
      use: isCi
        ? { ...devices["Desktop Chrome"] }
        : { ...devices["Desktop Chrome"], channel: "chrome" },
    },
  ],
});
