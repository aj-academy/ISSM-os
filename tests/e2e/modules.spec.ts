import { expect, test } from "@playwright/test";
import {
  liveIdentitiesConfigured,
  identityCredentials,
  signInIdentity,
} from "../helpers/live-supabase";
import { moduleLogin } from "../helpers/e2e-login";

test("MOD-01 root never renders the retired module cards", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Academic Operations" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Admissions" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Placements" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Enter Academics" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Enter Admissions" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Enter Placements" })).toHaveCount(0);
  await expect(page.getByLabel(/Email or username|Official email/)).toBeVisible();
});

test("MOD-02 Academic login stays on its own form", async ({ page }) => {
  await page.goto("/academics/login");
  await expect(page).toHaveURL(/\/academics\/login/);
  await expect(page.getByRole("heading", { name: "Academic Operations" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to Module Selection" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Main sign-in" })).toBeVisible();
});

test("MOD-03 Admissions login is directly reachable", async ({ page }) => {
  await page.goto("/admissions/login");
  await expect(page).toHaveURL(/\/admissions\/login/);
  await expect(page.getByRole("heading", { name: "Admissions" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to Module Selection" })).toHaveCount(0);
});

test("MOD-04 Placements login is directly reachable", async ({ page }) => {
  await page.goto("/placements/login");
  await expect(page).toHaveURL(/\/placements\/login/);
  await expect(page.getByRole("heading", { name: "Placements" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to Module Selection" })).toHaveCount(0);
});

test("MOD-05 all three module logins share the same credential fields", async ({ page }) => {
  for (const route of ["/academics/login", "/admissions/login", "/placements/login"]) {
    await page.goto(route);
    await expect(page.getByLabel(/Email or username|Official email/)).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Forgot password" })).toBeVisible();
    await expect(page.locator("select[name='role']")).toHaveCount(0);
  }
});

test("LOGIN-PUBLIC four module login pages remain publicly reachable", async ({ page }) => {
  for (const route of [
    "/academics/login",
    "/admissions/login",
    "/placements/login",
    "/super-admin/login",
  ]) {
    await page.goto(route);
    await expect(page).toHaveURL(new RegExp(`${route.replace(/\//g, "\\/")}$`));
    await expect(page).not.toHaveURL(/modules\/denied|unauthorized/i);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByLabel(/Email or username|Official email/)).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();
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
  await expect(page.getByLabel(/Email or username|Official email/)).toBeVisible();
  await page.goto("/student/timetable");
  await expect(page).toHaveURL(/\/academics\/(login|student\/timetable)/);
});

test.describe("authenticated module boundaries", () => {
  test.skip(!liveIdentitiesConfigured(), "development identities are not configured");
  test.setTimeout(180_000);

  test("LOGIN-PUBLIC authenticated user can open another module login without denied redirect", async ({
    page,
  }) => {
    const { email, password } = identityCredentials("facultyA");
    await moduleLogin(page, {
      path: "/academics/login",
      email,
      password,
      role: "FACULTY",
    });
    await expect(page).toHaveURL(/\/academics\//, { timeout: 30_000 });

    await page.goto("/admissions/login");
    await expect(page).toHaveURL(/\/admissions\/login/);
    await expect(page).not.toHaveURL(/modules\/denied|unauthorized/i);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByLabel(/Email or username|Official email/)).toBeVisible();
  });

  test("MOD-06 / MOD-07 / SEC-MOD-01 / SEC-MOD-03 academic student cannot enter Admissions or Placements admin", async ({
    page,
  }) => {
    const { email, password } = identityCredentials("studentA");
    await moduleLogin(page, {
      path: "/academics/login",
      email,
      password,
      role: "STUDENT",
    });
    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible({ timeout: 30_000 });

    await page.goto("/admissions/dashboard");
    await expect(page.getByRole("heading", { name: /You do not have access to this ISSM module/i })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("link", { name: "Go to your workspace" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to Module Selection" })).toHaveCount(0);

    await page.goto("/placements/companies");
    await expect(page).toHaveURL(/unauthorized|login|denied|placements\/login/i, { timeout: 30_000 });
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
      await moduleLogin(page, {
        path: "/academics/login",
        email,
        password,
        role: "FACULTY_COORDINATOR",
      });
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
        await expect(page.getByRole("heading", { name: "Command Center" })).toBeVisible({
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
