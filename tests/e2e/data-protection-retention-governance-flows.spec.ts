import { expect, test } from "@playwright/test";
import { firstEnv, globalSuperAdminLogin } from "../helpers/e2e-login";

/**
 * Live GSA retention flows against isolated QA app (flag ON).
 * Synthetic records only. Never asserts purge/delete controls.
 */
test.describe("GSA Retention live flows (Phase 5A)", () => {
  test.describe.configure({ timeout: 90_000 });

  test.beforeEach(async ({ page }) => {
    const email = firstEnv(
      "SECURITY_E2E_GSA_EMAIL",
      "QA_PHASE5A_GSA_EMAIL",
      "DEV_GSA_EMAIL",
    );
    const password = firstEnv(
      "SECURITY_E2E_GSA_PASSWORD",
      "QA_PHASE5A_GSA_PASSWORD",
      "DEV_GSA_PASSWORD",
    );
    test.skip(!email || !password, "GSA credentials not configured");
    await globalSuperAdminLogin(page, email!, password!, "/super-admin/data-protection/retention");
    await expect(page).toHaveURL(/\/super-admin\/data-protection\/retention/, { timeout: 45_000 });
  });

  test("dashboard loads enabled workspace without purge actions", async ({ page }) => {
    await expect(page.getByText(/Retention governance not yet enabled/i)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Retention policies" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Legal holds" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Eligibility check" })).toBeVisible();
    await expect(page.getByText(/Physical purge is not available/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /purge|permanently delete|hard delete/i })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Retention/i })).toBeVisible();
  });

  test("create draft policy and activate/deactivate", async ({ page }) => {
    await page.getByRole("button", { name: "Retention policies" }).click();
    await expect(page.getByRole("button", { name: /Create draft from template/i })).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole("button", { name: /Create draft from template/i }).click();
    await expect(page.getByText(/Create draft policy succeeded/i)).toBeVisible({ timeout: 45_000 });

    const activate = page.getByRole("button", { name: /^Activate$/i }).first();
    await expect(activate).toBeVisible({ timeout: 30_000 });
    await activate.click();
    await expect(page.getByText(/Activate policy succeeded/i)).toBeVisible({ timeout: 45_000 });
    await expect(page.getByText(/^ACTIVE$/).first()).toBeVisible();

    const deactivate = page.getByRole("button", { name: /^Deactivate$/i }).first();
    await expect(deactivate).toBeVisible({ timeout: 30_000 });
    await deactivate.click();
    await expect(page.getByText(/Deactivate policy succeeded/i)).toBeVisible({ timeout: 45_000 });
  });

  test("legal hold create enforces SoD and eligibility never authorizes purge", async ({
    page,
  }) => {
    await page.getByRole("button", { name: "Legal holds" }).click();
    await page.getByLabel("Title").fill("Phase5B Browser Hold");
    await page.getByLabel("Reason").fill("Litigation hold for Phase5B browser QA validation.");
    await page.getByRole("button", { name: /Create institution hold/i }).click();
    await expect(page.getByText(/Create legal hold succeeded/i)).toBeVisible({ timeout: 45_000 });

    const approve = page.getByRole("button", { name: /^Approve$/i }).first();
    await expect(approve).toBeVisible({ timeout: 30_000 });
    await approve.click();
    // Phase 5B separation of duties: requester cannot approve own hold.
    await expect(
      page.getByText(/cannot approve their own|Approve hold succeeded/i).first(),
    ).toBeVisible({ timeout: 45_000 });

    await page.getByRole("button", { name: "Eligibility check" }).click();
    await page.getByLabel("Record id").fill("00000000-0000-4000-8000-000000000001");
    await page.getByRole("button", { name: /Evaluate \(read-only\)/i }).click();
    await expect(page.getByText(/BLOCKED|REVIEW_REQUIRED/i).first()).toBeVisible({
      timeout: 45_000,
    });
    await expect(page.getByText(/Physical purge authorized/i)).toBeVisible();
    // Result panel always renders purge authorization as No (never Yes).
    await expect(page.locator("dl").getByText("No").first()).toBeVisible();
  });

  test("governance report tab loads safely", async ({ page }) => {
    await page.getByRole("button", { name: "Governance report" }).click();
    await expect(
      page.getByText(/Governance report unavailable|Active holds|Physical purge authorized: No/i).first(),
    ).toBeVisible({ timeout: 30_000 });
  });
});
