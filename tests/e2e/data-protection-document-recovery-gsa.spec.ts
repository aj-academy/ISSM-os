import { expect, test } from "@playwright/test";
import { firstEnv, globalSuperAdminLogin } from "../helpers/e2e-login";

/**
 * Authenticated GSA browser acceptance for Document Recovery shell.
 * Isolated QA / local only. Skips when GSA credentials are absent.
 * Does not quarantine, restore, or mutate production documents.
 */
test.describe("GSA Document Recovery workspace (Phase 4 acceptance)", () => {
  test("unauthenticated users cannot open Document Recovery", async ({ page }) => {
    await page.goto("/super-admin/data-protection/documents");
    await expect(page).toHaveURL(/\/(super-admin\/login|login)/);
  });

  test("GSA can open Document Recovery route when credentials exist", async ({ page }) => {
    const email = firstEnv(
      "SECURITY_E2E_GSA_EMAIL",
      "DEV_GSA_EMAIL",
      "E2E_GLOBAL_SUPER_ADMIN_EMAIL",
      "E2E_SUPER_ADMIN_EMAIL",
    );
    const password = firstEnv(
      "SECURITY_E2E_GSA_PASSWORD",
      "DEV_GSA_PASSWORD",
      "E2E_GLOBAL_SUPER_ADMIN_PASSWORD",
      "E2E_SUPER_ADMIN_PASSWORD",
    );
    test.skip(!email || !password, "GSA credentials not configured");

    await globalSuperAdminLogin(page, email, password);
    await page.goto("/super-admin/data-protection/documents");
    await expect(page).toHaveURL(/\/super-admin\/data-protection\/documents/, {
      timeout: 45_000,
    });
    // Shell should render without crashing; flag may hide operational actions when OFF.
    await expect(page.locator("body")).toBeVisible();
    const blocked = page.getByText(/not enabled|disabled|coming soon|unavailable/i);
    const workspace = page.getByText(/document recovery|quarantine|recovery/i);
    await expect(blocked.or(workspace).first()).toBeVisible({ timeout: 45_000 });
  });
});
