import { expect, test } from "@playwright/test";
import { firstEnv, globalSuperAdminLogin } from "../helpers/e2e-login";

/**
 * Authenticated GSA browser acceptance for Retention & Legal Holds.
 * Isolated QA / local only. Skips when GSA credentials are absent.
 * Never asserts physical delete controls.
 */
test.describe("GSA Retention governance workspace (Phase 5A acceptance)", () => {
  test("unauthenticated users cannot open Retention workspace", async ({ page }) => {
    await page.goto("/super-admin/data-protection/retention");
    await expect(page).toHaveURL(/\/(super-admin\/login|login)/);
  });

  test("GSA can open Retention workspace (enabled or safe disabled shell)", async ({ page }) => {
    const email = firstEnv(
      "SECURITY_E2E_GSA_EMAIL",
      "QA_PHASE5A_GSA_EMAIL",
      "DEV_GSA_EMAIL",
      "E2E_GLOBAL_SUPER_ADMIN_EMAIL",
    );
    const password = firstEnv(
      "SECURITY_E2E_GSA_PASSWORD",
      "QA_PHASE5A_GSA_PASSWORD",
      "DEV_GSA_PASSWORD",
      "E2E_GLOBAL_SUPER_ADMIN_PASSWORD",
    );
    test.skip(!email || !password, "GSA credentials not configured");

    await globalSuperAdminLogin(
      page,
      email,
      password,
      "/super-admin/data-protection/retention",
    );
    await expect(page).toHaveURL(/\/super-admin\/data-protection\/retention/, {
      timeout: 45_000,
    });
    await expect(page.locator("body")).toBeVisible();

    const disabledShell = page.getByText(/Retention governance not yet enabled/i);
    const workspace = page.getByText(/Retention policies|Legal holds|Eligibility check|Physical purge is not available/i);
    await expect(disabledShell.or(workspace).first()).toBeVisible({ timeout: 45_000 });

    await expect(page.getByRole("button", { name: /purge|permanently delete|hard delete/i })).toHaveCount(0);
  });

  test("non-GSA session cannot open Retention workspace", async ({ page }) => {
    const email =
      process.env.QA_PHASE4_STUDENT_EMAIL ||
      firstEnv("E2E_STUDENT_EMAIL", "DEV_ACADEMICS_STUDENT_EMAIL");
    const password =
      process.env.QA_PHASE4_STUDENT_PASSWORD ||
      firstEnv("E2E_STUDENT_PASSWORD", "DEV_ACADEMICS_STUDENT_PASSWORD");
    test.skip(!email || !password, "Student credentials not configured for unauthorized denial check");

    await page.goto("/super-admin/login");
    await page.getByLabel("Official email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.goto("/super-admin/data-protection/retention");
    await expect(page).not.toHaveURL(/\/super-admin\/data-protection\/retention$/);
  });
});
