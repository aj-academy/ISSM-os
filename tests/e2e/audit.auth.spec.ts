import { expect, test } from "@playwright/test";
import { identityCredentials, liveIdentitiesConfigured } from "../helpers/live-supabase";

test.describe("concurrent login and logout", () => {
  test.skip(!liveIdentitiesConfigured(), "development identities are not configured");
  test.setTimeout(180_000);

  test("AUD-AUTH-03 parallel Playwright logins and logouts still succeed", async ({
    browser,
  }) => {
    const identities = ["studentA", "facultyA", "coordinatorProgrammeA"] as const;

    await Promise.all(
      identities.map(async (key) => {
        const { email, password } = identityCredentials(key);
        const context = await browser.newContext();
        const page = await context.newPage();
        await page.goto("/academics/login");
        await page.getByLabel("Official email").fill(email);
        await page.getByLabel("Password").fill(password);
        await page.getByRole("button", { name: "Sign in" }).click();
        await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible({
          timeout: 30_000,
        });
        await page.getByRole("button", { name: "Sign out" }).click();
        await expect(page.getByRole("heading", { name: "ISSM College OS" })).toBeVisible({
          timeout: 30_000,
        });
        await context.close();
      }),
    );
  });
});
