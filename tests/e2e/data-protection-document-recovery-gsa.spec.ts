import { expect, test } from "@playwright/test";
import { firstEnv, globalSuperAdminLogin } from "../helpers/e2e-login";

/**
 * Authenticated GSA browser acceptance for Document Recovery shell.
 * Isolated QA / local only. Skips when GSA credentials are absent.
 * Does not quarantine, restore, or mutate documents.
 */
test.describe("GSA Document Recovery workspace (Phase 4 acceptance)", () => {
  test("unauthenticated users cannot open Document Recovery", async ({ page }) => {
    await page.goto("/super-admin/data-protection/documents");
    await expect(page).toHaveURL(/\/(super-admin\/login|login)/);
  });

  test("GSA login reaches Document Recovery with feature-disabled shell", async ({ page }) => {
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

    await globalSuperAdminLogin(
      page,
      email,
      password,
      "/super-admin/data-protection/documents",
    );
    await expect(page).toHaveURL(/\/super-admin\/data-protection\/documents/, {
      timeout: 45_000,
    });
    await expect(page.locator("body")).toBeVisible();

    // Feature flag OFF: operational enablement copy must remain visible; no live mutations.
    const disabledShell = page.getByText(/Document Recovery not yet enabled/i);
    const workspace = page.getByText(/document recovery|quarantine|recovery/i);
    await expect(disabledShell.or(workspace).first()).toBeVisible({ timeout: 45_000 });

    // Institution filter/chrome may exist; never assert live recovery actions when disabled.
    await expect(page.getByRole("button", { name: /quarantine|restore|purge/i })).toHaveCount(0);
  });

  test("non-GSA session cannot open Document Recovery workspace", async ({ page }) => {
    const studentEmail = firstEnv("E2E_STUDENT_EMAIL", "DEV_ACADEMICS_STUDENT_EMAIL");
    const studentPassword = firstEnv("E2E_STUDENT_PASSWORD", "DEV_ACADEMICS_STUDENT_PASSWORD");
    // Prefer synthetic QA student when explicitly provided for isolated QA.
    const qaStudentEmail = process.env.QA_PHASE4_STUDENT_EMAIL;
    const qaStudentPassword = process.env.QA_PHASE4_STUDENT_PASSWORD;
    const email = qaStudentEmail || studentEmail;
    const password = qaStudentPassword || studentPassword;
    test.skip(!email || !password, "Student credentials not configured for unauthorized denial check");

    await page.goto("/super-admin/login");
    await page.getByLabel("Official email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.goto("/super-admin/data-protection/documents");
    await expect(page).not.toHaveURL(/\/super-admin\/data-protection\/documents$/);
  });
});
