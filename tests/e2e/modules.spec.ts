import { expect, test } from "@playwright/test";
import {
  liveIdentitiesConfigured,
  identityCredentials,
  signInIdentity,
} from "../helpers/live-supabase";

test("MOD-01 root displays Academics, Admissions, Placements", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "ISSM College OS" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Academic Operations" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Admissions" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Placements" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Enter Academics" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Enter Admissions" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Enter Placements" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Enter Attendance/i })).toHaveCount(0);
});

test("MOD-02 Academic card leads to Academic login", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Enter Academics" }).click();
  await expect(page).toHaveURL(/\/academics\/login/);
  await expect(page.getByRole("heading", { name: "Academic Operations" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to Module Selection" })).toBeVisible();
});

test("MOD-03 Admissions card leads to Admissions login", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Enter Admissions" }).click();
  await expect(page).toHaveURL(/\/admissions\/login/);
  await expect(page.getByRole("heading", { name: "Admissions" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("MOD-04 Placements card leads to Placements login", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Enter Placements" }).click();
  await expect(page).toHaveURL(/\/placements\/login/);
  await expect(page.getByRole("heading", { name: "Placements" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("MOD-05 all three module logins share the same credential fields", async ({ page }) => {
  for (const route of ["/academics/login", "/admissions/login", "/placements/login"]) {
    await page.goto(route);
    await expect(page.getByLabel("Official email")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Forgot password" })).toBeVisible();
    await expect(page.locator("select[name='role']")).toHaveCount(0);
  }
});

test("MOD-10 unauthenticated protected module routes redirect to the matching login", async ({
  page,
}) => {
  await page.goto("/academics/student/timetable");
  await expect(page).toHaveURL(/\/academics\/login/);
  await page.goto("/admissions/dashboard");
  await expect(page).toHaveURL(/\/admissions\/login/);
  await page.goto("/placements/dashboard");
  await expect(page).toHaveURL(/\/placements\/login/);
});

test("MOD-12 / MOD-13 password recovery and academic timetable bookmark stay reachable", async ({
  page,
}) => {
  await page.goto("/forgot-password?module=ACADEMICS");
  await expect(page.getByRole("heading", { name: /forgot|reset/i })).toBeVisible();
  await expect(page.getByLabel("Official email")).toBeVisible();
  await page.goto("/student/timetable");
  await expect(page).toHaveURL(/\/academics\/(login|student\/timetable)/);
});

test.describe("authenticated module boundaries", () => {
  test.skip(!liveIdentitiesConfigured(), "development identities are not configured");
  test.setTimeout(180_000);

  test("MOD-06 / MOD-07 / SEC-MOD-01 / SEC-MOD-03 academic-only student cannot enter other modules", async ({
    page,
  }) => {
    const { email, password } = identityCredentials("studentA");
    await page.goto("/academics/login");
    await page.getByLabel("Official email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByLabel("Switch Module")).toHaveCount(0);

    await page.goto("/admissions/dashboard");
    await expect(page.getByRole("heading", { name: /You do not have access to this ISSM module/i })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("link", { name: "Back to Module Selection" })).toBeVisible();

    await page.goto("/placements/dashboard");
    await expect(page.getByRole("heading", { name: /You do not have access to this ISSM module/i })).toBeVisible({
      timeout: 30_000,
    });
  });

  test("MOD-08 / MOD-09 multi-module user can enter granted modules and sees only those in the switcher", async ({
    page,
  }) => {
    const { email, password } = identityCredentials("coordinatorProgrammeA");
    const admin = await signInIdentity("superAdmin");
    const userRow = await admin.from("users").select("id, institution_id").eq("email", email).maybeSingle();
    expect(userRow.error).toBeNull();
    const userId = userRow.data?.id as string;
    const institutionId = userRow.data?.institution_id as string;
    const adminUser = await admin.auth.getUser();
    const grantedBy = adminUser.data.user?.id ?? userId;

    await admin.from("user_module_access").upsert(
      {
        institution_id: institutionId,
        user_id: userId,
        module: "ADMISSIONS",
        status: "ACTIVE",
        granted_by: grantedBy,
      },
      { onConflict: "user_id,module" },
    );

    try {
      await page.goto("/academics/login");
      await page.getByLabel("Official email").fill(email);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByRole("heading", { name: "Coordinator Dashboard" })).toBeVisible({
        timeout: 30_000,
      });
      const switcher = page.getByLabel("Switch Module");
      await expect(switcher).toBeVisible();
      await expect(switcher.getByRole("link", { name: "Admissions" })).toBeVisible();
      await expect(switcher.getByRole("link", { name: "Placements" })).toHaveCount(0);

      await switcher.getByRole("link", { name: "Admissions" }).click();
      const membership = await admin.from("admissions_staff_memberships").insert({
        institution_id: institutionId,
        user_id: userId,
        role_code: "COUNSELLOR",
        status: "ACTIVE",
        created_by: grantedBy,
        updated_by: grantedBy,
      });
      if (membership.error) {
        await expect(page.getByRole("heading", { name: /Access denied|You do not have access/i })).toBeVisible({
          timeout: 30_000,
        });
      } else {
        await page.goto("/admissions/dashboard");
        await expect(page.getByRole("heading", { name: "Admissions foundation" })).toBeVisible({
          timeout: 30_000,
        });
        await expect(page.getByRole("link", { name: "Team Access" })).toHaveCount(0);
        await admin.from("admissions_staff_memberships").update({ status: "INACTIVE" }).eq("user_id", userId);
      }

      await page.goto("/placements/dashboard");
      await expect(page.getByRole("heading", { name: /You do not have access to this ISSM module/i })).toBeVisible({
        timeout: 30_000,
      });
    } finally {
      await admin
        .from("user_module_access")
        .update({ status: "INACTIVE" })
        .eq("user_id", userId)
        .eq("module", "ADMISSIONS");
    }
  });
});
