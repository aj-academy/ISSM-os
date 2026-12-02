import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { moduleLogin } from "../helpers/e2e-login";

const QA_REF = "wfjfqrhrvfxhtehipnwv";

function isQaSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
  const secret = process.env.SUPABASE_SECRET_KEY ?? "";
  return url.includes(`${QA_REF}.supabase.co`) && key.length > 0 && secret.length > 0;
}

function qaAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SECRET_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

async function assertNoOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(1);
}

test.describe("Password recovery public routes, HTTP 303 & fail-closed UI", () => {
  test.describe.configure({ timeout: 120_000 });

  test("direct /reset-password access without recovery state fails closed", async ({ page }) => {
    for (const path of [
      "/reset-password",
      "/reset-password?module=ACADEMICS",
      "/reset-password?module=ADMISSIONS",
      "/reset-password?module=PLACEMENTS",
      "/reset-password?module=VENDOR",
    ]) {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: /Reset link unavailable/i })).toBeVisible();
      await expect(page.locator("input[name='password']")).toHaveCount(0);
      await expect(page.locator("input[name='confirmPassword']")).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Request a new reset link" })).toBeVisible();
    }
  });

  test("missing or malformed token_hash on /auth/recover fails closed without reset form", async ({
    page,
  }) => {
    await page.goto("/auth/recover", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /Reset link unavailable/i })).toBeVisible();

    await page.goto("/auth/recover?token_hash=abc&type=magiclink", {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByRole("heading", { name: /Reset link unavailable/i })).toBeVisible();
  });

  test("POST /auth/recover/confirm failure uses HTTP 303 and browser follows via GET", async ({
    page,
  }) => {
    const confirmResponses: number[] = [];
    const forgotMethods: string[] = [];

    page.on("response", (res) => {
      if (new URL(res.url()).pathname === "/auth/recover/confirm") {
        confirmResponses.push(res.status());
      }
    });
    page.on("request", (req) => {
      if (new URL(req.url()).pathname === "/forgot-password") {
        forgotMethods.push(req.method());
      }
    });

    await page.goto(
      "/auth/recover?token_hash=invalid-token-e2e-check&type=recovery&redirect_to=https%3A%2F%2Fone.issm.in%2Fauth%2Fcallback%3Fnext%3D%252Freset-password%253Fmodule%253DADMISSIONS",
      { waitUntil: "domcontentloaded" },
    );

    await expect(page.getByRole("heading", { name: "Continue password reset" })).toBeVisible();
    await page.getByRole("button", { name: "Continue to reset password" }).click();

    await expect(page).toHaveURL(/\/forgot-password\?error=recovery_link_invalid&module=ADMISSIONS/, {
      timeout: 30_000,
    });
    await expect(page.getByRole("alert")).toContainText(/invalid or has expired/i);
    expect(confirmResponses).toContain(303);
    expect(confirmResponses).not.toContain(307);
    expect(forgotMethods.length).toBeGreaterThan(0);
    expect(forgotMethods.every((m) => m === "GET")).toBe(true);
  });

  test("forgot-password and vendor forgot-password preserve enumeration protection", async ({
    page,
  }) => {
    await page.goto("/forgot-password?module=ACADEMICS", { waitUntil: "domcontentloaded" });
    await page.getByLabel("Official email").fill("nonexistent-e2e-probe@example.com");
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByRole("status")).toContainText(
      /If an account exists for this email address, a password reset link will be sent\./i,
      { timeout: 30_000 },
    );

    await page.goto("/vendor/forgot-password", { waitUntil: "domcontentloaded" });
    await page.getByLabel("Work email").fill("nonexistent-vendor-probe@example.com");
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByRole("status")).toContainText(
      /If an account exists for this email address, a password reset link will be sent\./i,
      { timeout: 30_000 },
    );
  });
});

test.describe("Live QA cross-browser password recovery end-to-end", () => {
  test.setTimeout(180_000);

  test("full cross-browser + scanner-safe + mobile recovery lifecycle on QA Supabase", async ({
    browser,
    baseURL,
  }) => {
    const qaEmail =
      process.env.QA_FACULTY_EMAIL ||
      process.env.DEV_ACADEMICS_FACULTY_EMAIL ||
      process.env.SECURITY_E2E_FACULTY_A_EMAIL ||
      "";
    const qaPassword =
      process.env.QA_FACULTY_PASSWORD ||
      process.env.DEV_ACADEMICS_FACULTY_PASSWORD ||
      process.env.SECURITY_E2E_FACULTY_A_PASSWORD ||
      "";

    test.skip(
      !isQaSupabaseConfigured() || !qaEmail || !qaPassword,
      "QA Supabase credentials or QA faculty test identity not configured",
    );

    const admin = qaAdminClient();
    const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
      type: "recovery",
      email: qaEmail,
      options: {
        redirectTo: `${baseURL}/auth/callback?next=${encodeURIComponent("/reset-password?module=ACADEMICS")}`,
      },
    });
    expect(linkError).toBeNull();
    const tokenHash = linkData?.properties?.hashed_token;
    expect(tokenHash).toBeTruthy();

    const recoveryUrl = `${baseURL}/auth/recover?token_hash=${encodeURIComponent(tokenHash!)}&type=recovery&redirect_to=${encodeURIComponent(`${baseURL}/auth/callback?next=${encodeURIComponent("/reset-password?module=ACADEMICS")}`)}`;
    const newPassword = `IssmQaReset!${Date.now()}`;

    // 1. Simulate normal logged-in session trying to visit /reset-password directly -> must fail closed!
    const normalCtx = await browser.newContext({ baseURL });
    const normalPage = await normalCtx.newPage();
    try {
      await moduleLogin(normalPage, {
        path: "/academics/login",
        email: qaEmail,
        password: qaPassword,
      });
      await normalPage.goto("/reset-password?module=ACADEMICS", { waitUntil: "domcontentloaded" });
      await expect(normalPage.getByRole("heading", { name: /Reset link unavailable/i })).toBeVisible();
      await expect(normalPage.locator("input[name='password']")).toHaveCount(0);
    } finally {
      await normalCtx.close();
    }

    // 2. Simulate email security scanner prefetch GET on /auth/recover and /auth/recover/confirm
    const scannerGet1 = await fetch(recoveryUrl, { redirect: "manual" });
    expect(scannerGet1.status).toBe(200);
    const scannerGet2 = await fetch(
      `${baseURL}/auth/recover/confirm?token_hash=${encodeURIComponent(tokenHash!)}&type=recovery`,
      { redirect: "manual" },
    );
    expect([303, 307]).toContain(scannerGet2.status);

    // 3. Open in fresh incognito/different-browser context on mobile viewport
    const recoveryCtx = await browser.newContext({
      baseURL,
      viewport: { width: 390, height: 844 },
    });
    const page = await recoveryCtx.newPage();

    const confirmStatuses: number[] = [];
    const resetMethods: string[] = [];
    page.on("response", (res) => {
      if (new URL(res.url()).pathname === "/auth/recover/confirm") {
        confirmStatuses.push(res.status());
      }
    });
    page.on("request", (req) => {
      if (new URL(req.url()).pathname === "/reset-password") {
        resetMethods.push(req.method());
      }
    });

    try {
      await page.goto(recoveryUrl, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: "Continue password reset" })).toBeVisible();
      await assertNoOverflow(page);

      // Confirm POST -> must return HTTP 303 -> GET /reset-password?module=ACADEMICS
      await page.getByRole("button", { name: "Continue to reset password" }).click();
      await expect(page).toHaveURL(/\/reset-password\?module=ACADEMICS/, { timeout: 30_000 });
      await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
      await assertNoOverflow(page);

      expect(confirmStatuses).toEqual([303]);
      expect(resetMethods).toEqual(["GET"]);

      // Recovery session must not bypass login into protected dashboards
      await page.goto("/academics/faculty", { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(/\/reset-password/, { timeout: 30_000 });

      // Navigate back with module query preserved
      await page.goto("/reset-password?module=ACADEMICS", { waitUntil: "domcontentloaded" });
      await expect(page.getByLabel("New password")).toBeVisible();

      // Capture recovery cookies before completion to verify cross-context/session revocation replay fails
      const capturedCookies = await recoveryCtx.cookies();
      expect(capturedCookies.some((c) => c.name === "issm_pwd_recovery")).toBe(true);

      // Test password mismatch validation
      await page.getByLabel("New password").fill(newPassword);
      await page.getByLabel("Confirm password").fill(`${newPassword}-mismatch`);
      await page.getByRole("button", { name: "Update password" }).click();
      await expect(page.getByText("Passwords do not match.")).toBeVisible();

      // Update with valid matching password
      await page.getByLabel("Confirm password").fill(newPassword);
      await page.getByRole("button", { name: "Update password" }).click();
      await expect(page.getByRole("status")).toContainText(
        /Your password has been reset successfully\. Please sign in with your new password\./i,
        { timeout: 30_000 },
      );

      // Replay captured cookies in a separate browser context (simulates cross-instance replay after global signOut)
      const replayCtx = await browser.newContext({ baseURL });
      try {
        await replayCtx.addCookies(capturedCookies);
        const replayPage = await replayCtx.newPage();
        await replayPage.goto("/reset-password?module=ACADEMICS", { waitUntil: "domcontentloaded" });
        await expect(replayPage.getByRole("heading", { name: /Reset link unavailable/i })).toBeVisible();
        await expect(replayPage.locator("input[name='password']")).toHaveCount(0);
      } finally {
        await replayCtx.close();
      }

      // Already-used token cannot be confirmed again
      await page.goto(recoveryUrl, { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "Continue to reset password" }).click();
      await expect(page).toHaveURL(/\/forgot-password\?error=recovery_link_invalid/, {
        timeout: 30_000,
      });

      // Old password must fail on fresh sign-in
      await page.goto("/academics/login", { waitUntil: "domcontentloaded" });
      await page.getByLabel("Email or username").fill(qaEmail);
      await page.getByLabel("Password").fill(qaPassword);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByText(/Invalid email or password/i)).toBeVisible({
        timeout: 30_000,
      });

      // New password must sign in cleanly and open authorized dashboard
      await moduleLogin(page, {
        path: "/academics/login",
        email: qaEmail,
        password: newPassword,
      });
      await expect(page).toHaveURL(/\/academics\/faculty/, { timeout: 30_000 });
    } finally {
      await recoveryCtx.close();
      // Restore QA identity's original password so other QA suites stay green.
      const { data: usersList } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
      const targetUser = usersList?.users?.find(
        (u) => u.email?.toLowerCase() === qaEmail.toLowerCase(),
      );
      if (targetUser) {
        await admin.auth.admin.updateUserById(targetUser.id, { password: qaPassword });
      }
    }
  });

  test("vendor portal recovery and invite token_hash compatibility on QA Supabase", async ({
    browser,
    baseURL,
  }) => {
    const vendorEmail = process.env.QA_VENDOR_EMAIL || process.env.DEV_VENDOR_PORTAL_UAT_EMAIL || "";
    const vendorPassword =
      process.env.QA_VENDOR_PASSWORD || process.env.DEV_VENDOR_PORTAL_UAT_PASSWORD || "";

    test.skip(
      !isQaSupabaseConfigured() || !vendorEmail || !vendorPassword,
      "QA Supabase credentials or QA vendor test identity not configured",
    );

    const admin = qaAdminClient();

    // A. Vendor recovery via /auth/recover -> 303 -> /reset-password?module=VENDOR -> /vendor/login
    const { data: vendorLink, error: vendorErr } = await admin.auth.admin.generateLink({
      type: "recovery",
      email: vendorEmail,
      options: {
        redirectTo: `${baseURL}/auth/callback?next=${encodeURIComponent("/reset-password?module=VENDOR")}`,
      },
    });
    expect(vendorErr).toBeNull();
    const vendorHash = vendorLink?.properties?.hashed_token;
    expect(vendorHash).toBeTruthy();

    const newVendorPassword = `IssmVendorReset!${Date.now()}`;
    const vendorCtx = await browser.newContext({ baseURL });
    const vendorPage = await vendorCtx.newPage();

    try {
      await vendorPage.goto(
        `${baseURL}/auth/recover?token_hash=${encodeURIComponent(vendorHash!)}&type=recovery&redirect_to=${encodeURIComponent(`${baseURL}/auth/callback?next=${encodeURIComponent("/reset-password?module=VENDOR")}`)}`,
        { waitUntil: "domcontentloaded" },
      );
      await vendorPage.getByRole("button", { name: "Continue to reset password" }).click();
      await expect(vendorPage).toHaveURL(/\/reset-password\?module=VENDOR/, { timeout: 30_000 });
      await vendorPage.getByLabel("New password").fill(newVendorPassword);
      await vendorPage.getByLabel("Confirm password").fill(newVendorPassword);
      await vendorPage.getByRole("button", { name: "Update password" }).click();
      await expect(vendorPage.getByRole("status")).toContainText(
        /Your password has been reset successfully/i,
        { timeout: 30_000 },
      );
      await vendorPage.getByRole("link", { name: "Sign in" }).click();
      await expect(vendorPage).toHaveURL(/\/vendor\/login/, { timeout: 30_000 });

      await vendorPage.getByLabel("Email or username").fill(vendorEmail);
      await vendorPage.getByLabel("Password").fill(newVendorPassword);
      await vendorPage.getByRole("button", { name: "Sign in" }).click();
      await expect(vendorPage).toHaveURL(/\/vendor\/dashboard/, { timeout: 30_000 });
    } finally {
      await vendorCtx.close();
      const { data: usersList } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
      const targetUser = usersList?.users?.find(
        (u) => u.email?.toLowerCase() === vendorEmail.toLowerCase(),
      );
      if (targetUser) {
        await admin.auth.admin.updateUserById(targetUser.id, { password: vendorPassword });
      }
    }

    // B. Invite token_hash compatibility via GET /auth/callback?type=invite -> /reset-password
    const inviteEmail = `qa-invite-compat-${Date.now()}@issm-test.invalid`;
    let createdInviteUserId: string | null = null;
    const inviteCtx = await browser.newContext({ baseURL });
    const invitePage = await inviteCtx.newPage();

    try {
      const { data: inviteLink, error: inviteErr } = await admin.auth.admin.generateLink({
        type: "invite",
        email: inviteEmail,
        options: {
          redirectTo: `${baseURL}/auth/callback?next=${encodeURIComponent("/reset-password?module=ACADEMICS")}`,
        },
      });
      expect(inviteErr).toBeNull();
      createdInviteUserId = inviteLink?.user?.id ?? null;
      const inviteHash = inviteLink?.properties?.hashed_token;
      expect(inviteHash).toBeTruthy();

      await invitePage.goto(
        `${baseURL}/auth/callback?token_hash=${encodeURIComponent(inviteHash!)}&type=invite&next=${encodeURIComponent("/reset-password?module=ACADEMICS")}`,
        { waitUntil: "domcontentloaded" },
      );
      await expect(invitePage).toHaveURL(/\/reset-password\?module=ACADEMICS/, { timeout: 30_000 });
      const invitePassword = `IssmInvitePass!${Date.now()}`;
      await invitePage.getByLabel("New password").fill(invitePassword);
      await invitePage.getByLabel("Confirm password").fill(invitePassword);
      await invitePage.getByRole("button", { name: "Update password" }).click();
      await expect(invitePage.getByRole("status")).toContainText(
        /Your password has been reset successfully/i,
        { timeout: 30_000 },
      );
    } finally {
      await inviteCtx.close();
      if (createdInviteUserId) {
        await admin.auth.admin.deleteUser(createdInviteUserId);
      }
    }
  });
});
