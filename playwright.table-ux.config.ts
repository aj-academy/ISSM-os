import { defineConfig, devices } from "@playwright/test";
import { loadLocalEnv } from "./tests/helpers/load-local-env";

loadLocalEnv();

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
