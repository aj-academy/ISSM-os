import { expect, test } from "@playwright/test";
import { envCred, moduleLogin } from "../helpers/e2e-login";

const admin = envCred(["QA_GSA_EMAIL"], ["QA_GSA_PASSWORD"]);
const counsellor = envCred(["QA_COUNSELLOR_B_EMAIL"], ["QA_COUNSELLOR_B_PASSWORD"]);
const configured = Boolean(
  process.env.ISSM_QA_PROJECT_REF === "wfjfqrhrvfxhtehipnwv" &&
  process.env.NEXT_PUBLIC_SUPABASE_URL === "https://wfjfqrhrvfxhtehipnwv.supabase.co" &&
  admin.email && admin.password && counsellor.email && counsellor.password &&
  admin.email.toLowerCase() !== counsellor.email.toLowerCase(),
);

test.use({ screenshot: "off", trace: "off", video: "off" });

test("independent staff sessions survive another employee signing out", async ({ browser, baseURL }) => {
  test.skip(!configured || !baseURL, "Two distinct QA fixture accounts and the QA app URL are required");
  test.setTimeout(240_000);
  const [adminContext, counsellorContext] = await Promise.all([
    browser.newContext({ baseURL, serviceWorkers: "block" }),
    browser.newContext({ baseURL, serviceWorkers: "block" }),
  ]);

  try {
    const [adminPage, counsellorPage] = await Promise.all([adminContext.newPage(), counsellorContext.newPage()]);
    await Promise.all([
      moduleLogin(adminPage, { path: "/login", ...admin }),
      moduleLogin(counsellorPage, { path: "/admissions/login", ...counsellor }),
    ]);
    await expect(adminPage).toHaveURL(/\/super-admin(?:\/|$)/);
    await expect(counsellorPage).toHaveURL(/\/admissions\/(dashboard|leads)(?:[/?]|$)/);
    const signOut = adminPage.getByRole("button", { name: "Sign out", exact: true }).first();
    const counsellorHome = counsellorPage.url();
    const otherTab = await counsellorContext.newPage();
    await otherTab.goto(counsellorHome);

    await signOut.click();
    await expect(adminPage).toHaveURL(/\/login(?:\?|$)/);
    await Promise.all([otherTab.reload(), counsellorPage.reload()]);
    for (const page of [otherTab, counsellorPage]) {
      await expect(page).toHaveURL(counsellorHome);
      await expect(page.getByRole("button", { name: "Sign out", exact: true }).first()).toBeVisible();
    }
    await adminPage.goto("/super-admin/dashboard");
    await expect(adminPage).toHaveURL(/\/super-admin\/login(?:\?|$)/);
  } finally {
    await Promise.all([adminContext.close(), counsellorContext.close()]);
  }
});
