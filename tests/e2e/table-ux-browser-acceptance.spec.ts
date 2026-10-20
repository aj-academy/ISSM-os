import { expect, test, type ConsoleMessage, type Page, type Response } from "@playwright/test";
import {
  envCred,
  globalSuperAdminLogin,
  logoutToGateway,
  moduleLogin,
} from "../helpers/e2e-login";

type ErrorBucket = {
  console: string[];
  hydration: string[];
  network: string[];
  pgrst200: string[];
  pgrst201: string[];
  unexpected4xx: string[];
  status500: string[];
};

const buckets: ErrorBucket[] = [];

function newBucket(): ErrorBucket {
  const bucket: ErrorBucket = {
    console: [],
    hydration: [],
    network: [],
    pgrst200: [],
    pgrst201: [],
    unexpected4xx: [],
    status500: [],
  };
  buckets.push(bucket);
  return bucket;
}

function attachMonitors(page: Page, bucket: ErrorBucket) {
  page.on("console", (msg: ConsoleMessage) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (/favicon/i.test(text)) return;
    if (/hydration|Hydration/i.test(text)) {
      bucket.hydration.push(text);
      return;
    }
    bucket.console.push(text);
  });
  page.on("pageerror", (err) => {
    const text = String(err?.message ?? err);
    if (/hydration|Hydration/i.test(text)) bucket.hydration.push(text);
    else bucket.console.push(text);
  });
  page.on("response", async (res: Response) => {
    const url = res.url();
    const status = res.status();
    if (status >= 500) bucket.status500.push(`${status} ${url}`);
    if ((status === 400 || status === 401 || status === 403) && /\/rest\/v1\//i.test(url)) {
      bucket.unexpected4xx.push(`${status} ${url}`);
      try {
        const body = await res.text();
        if (/PGRST200/i.test(body)) bucket.pgrst200.push(body.slice(0, 160));
        if (/PGRST201/i.test(body)) bucket.pgrst201.push(body.slice(0, 160));
        bucket.network.push(`${status} ${url}`);
      } catch {
        /* ignore */
      }
    }
  });
}

async function visit(page: Page, path: string) {
  await page.goto(path, { waitUntil: "domcontentloaded", timeout: 90_000 });
}

async function expectListChrome(page: Page) {
  const pager = page.getByTestId("data-table-pagination");
  const academicPager = page.locator(".academic-pagination");
  const empty = page.getByText(/no (records|results|leads|applications|offers|students|faculty|documents)/i);
  const error = page.getByText(/unable to load|something went wrong|could not be loaded/i);
  const hasPager = (await pager.count()) > 0 || (await academicPager.count()) > 0;
  const hasEmpty = (await empty.count()) > 0;
  const hasError = (await error.count()) > 0;
  expect(hasError && hasEmpty).toBeFalsy();
  const bodyText = ((await page.locator("body").innerText().catch(() => "")) || "").trim();
  expect(
    hasPager ||
      hasEmpty ||
      hasError ||
      (await page.locator("table").count()) > 0 ||
      (await page.getByRole("heading").count()) > 0 ||
      bodyText.length > 40,
  ).toBeTruthy();
  if ((await pager.count()) > 0) {
    await expect(pager.getByText("‹ Previous")).toBeVisible();
    await expect(pager.getByText("Next ›")).toBeVisible();
  }
}

function assertClean(bucket: ErrorBucket) {
  const productConsole = bucket.console.filter(
    (t) =>
      !/Download the React DevTools/i.test(t) &&
      !/Fast Refresh/i.test(t) &&
      !/\[HMR\]/i.test(t) &&
      !/favicon/i.test(t) &&
      !/destination stream closed/i.test(t),
  );
  expect(bucket.hydration, bucket.hydration.join("\n")).toEqual([]);
  expect(bucket.status500, bucket.status500.join("\n")).toEqual([]);
  expect(bucket.pgrst200, bucket.pgrst200.join("\n")).toEqual([]);
  expect(bucket.pgrst201, bucket.pgrst201.join("\n")).toEqual([]);
  expect(productConsole, productConsole.join("\n")).toEqual([]);
}

test.describe("E2 table UX browser acceptance", () => {
  test.describe.configure({ mode: "serial", timeout: 240_000 });

  test.afterAll(() => {
    const merged = buckets.reduce(
      (acc, b) => {
        for (const key of Object.keys(acc) as (keyof ErrorBucket)[]) {
          acc[key].push(...b[key]);
        }
        return acc;
      },
      {
        console: [] as string[],
        hydration: [] as string[],
        network: [] as string[],
        pgrst200: [] as string[],
        pgrst201: [] as string[],
        unexpected4xx: [] as string[],
        status500: [] as string[],
      },
    );
    console.log(
      JSON.stringify({
        PRODUCT_CONSOLE_ERRORS: merged.console.filter((t) => !/favicon|HMR|DevTools|stream closed/i.test(t))
          .length,
        HYDRATION_ERRORS: merged.hydration.length,
        NETWORK_PRODUCT_ERRORS: merged.network.length,
        PGRST200: merged.pgrst200.length,
        PGRST201: merged.pgrst201.length,
        UNEXPECTED_4XX: merged.unexpected4xx.length,
        STATUS_500: merged.status500.length,
      }),
    );
  });

  test("Super Admin desks", async ({ page }) => {
    const bucket = newBucket();
    attachMonitors(page, bucket);
    const gsa = envCred(
      ["DEV_GSA_EMAIL", "SECURITY_E2E_GSA_EMAIL"],
      ["DEV_GSA_PASSWORD", "SECURITY_E2E_GSA_PASSWORD"],
    );
    test.skip(!gsa.email || !gsa.password, "GSA credentials missing");

    await globalSuperAdminLogin(page, gsa.email, gsa.password);
    await expect(page).toHaveURL(/\/super-admin\/(dashboard|users)/, { timeout: 90_000 });

    const campus = page.getByLabel("Campus");
    if (await campus.isVisible().catch(() => false)) {
      await campus.selectOption({ label: "Alagappa" });
      await page.waitForTimeout(1200);
      await visit(page, "/super-admin/users");
      await expectListChrome(page);
      await campus.selectOption({ label: "Malaysian" });
      await page.waitForTimeout(1200);
      await visit(page, "/super-admin/data");
      await expectListChrome(page);
    }

    for (const path of ["/super-admin/audit", "/super-admin/storage"]) {
      await visit(page, path);
      await expect(page).not.toHaveURL(/\/super-admin\/login/);
      await expectListChrome(page);
    }
    assertClean(bucket);
    await logoutToGateway(page);
  });

  test("Admissions operational desks", async ({ page }) => {
    const bucket = newBucket();
    attachMonitors(page, bucket);
    const admissions = envCred(
      ["DEV_ADMISSIONS_ADMIN_EMAIL"],
      ["DEV_ADMISSIONS_ADMIN_PASSWORD"],
    );
    const officer = envCred(
      ["DEV_ADMISSIONS_OFFICER_EMAIL"],
      ["DEV_ADMISSIONS_OFFICER_PASSWORD"],
    );
    test.skip(
      !(admissions.email && admissions.password) && !(officer.email && officer.password),
      "Admissions credentials missing",
    );

    // Admissions Admin login uses staff role ADMISSIONS_ADMIN ("Admissions Officer" in UI).
    // Module Admin ("Admin") requires MODULE_ADMIN module grant — also held by uiAdmissionsAdmin.
    const tryLogin = async (
      email: string,
      password: string,
      role: "ADMISSIONS_ADMIN" | "MODULE_ADMIN",
    ) => {
      await moduleLogin(page, {
        path: "/admissions/login",
        email,
        password,
        role,
      });
      try {
        await page.waitForURL((url) => !url.pathname.includes("/admissions/login"), {
          timeout: 90_000,
        });
        return true;
      } catch {
        const alert = await page.getByRole("alert").textContent().catch(() => null);
        // eslint-disable-next-line no-console
        console.log(
          JSON.stringify({
            login_failed_role: role,
            still_on_login: page.url().includes("/admissions/login"),
            alert_safe: alert ? alert.slice(0, 120) : null,
          }),
        );
        return false;
      }
    };

    let ok = false;
    if (admissions.email && admissions.password) {
      ok = await tryLogin(admissions.email, admissions.password, "ADMISSIONS_ADMIN");
      if (!ok) {
        ok = await tryLogin(admissions.email, admissions.password, "MODULE_ADMIN");
      }
    }
    if (!ok && officer.email && officer.password) {
      ok = await tryLogin(officer.email, officer.password, "ADMISSIONS_ADMIN");
    }
    expect(ok, "Admissions QA login must succeed after provision").toBeTruthy();
    await expect(page).not.toHaveURL(/\/admissions\/login/, { timeout: 10_000 });

    for (const path of [
      "/admissions/leads",
      "/admissions/applications",
      "/admissions/calls",
      "/admissions/duplicates",
      "/admissions/team",
    ]) {
      await visit(page, path);
      await expectListChrome(page);
    }

    await page.setViewportSize({ width: 768, height: 1024 });
    await visit(page, "/admissions/leads");
    await expectListChrome(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await visit(page, "/admissions/applications");
    await expectListChrome(page);

    assertClean(bucket);
    await logoutToGateway(page);
  });

  test("Academics operational desks", async ({ page }) => {
    const bucket = newBucket();
    attachMonitors(page, bucket);
    const academics = envCred(
      ["DEV_ACADEMICS_ADMIN_EMAIL"],
      ["DEV_ACADEMICS_ADMIN_PASSWORD"],
    );
    test.skip(!academics.email || !academics.password, "Academics credentials missing");

    await moduleLogin(page, {
      path: "/academics/login",
      email: academics.email,
      password: academics.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).not.toHaveURL(/\/academics\/login/, { timeout: 90_000 });

    for (const path of [
      "/academics/admin/students",
      "/academics/admin/faculty",
      "/academics/admin/documents",
      "/academics/admin/academic",
      "/academics/admin/assessments",
      "/academics/admin/assessments/reports",
      "/academics/admin/attendance",
      "/academics/admin/scopes",
    ]) {
      await visit(page, path);
      if (page.url().includes("/login")) continue;
      await expectListChrome(page);
    }
    assertClean(bucket);
    await logoutToGateway(page);
  });

  test("Placement operational desks + hotfix regression", async ({ page }) => {
    const bucket = newBucket();
    attachMonitors(page, bucket);
    const placement = envCred(
      ["DEV_PLACEMENTS_HEAD_EMAIL", "DEV_PLACEMENTS_ADMIN_EMAIL"],
      ["DEV_PLACEMENTS_HEAD_PASSWORD", "DEV_PLACEMENTS_ADMIN_PASSWORD"],
    );
    test.skip(!placement.email || !placement.password, "Placement credentials missing");

    await moduleLogin(page, {
      path: "/placements/login",
      email: placement.email,
      password: placement.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).not.toHaveURL(/\/placements\/login/, { timeout: 90_000 });

    for (const path of [
      "/placements/companies",
      "/placements/drives",
      "/placements/offers",
      "/placements/reports",
    ]) {
      await visit(page, path);
      if (page.url().includes("/login")) continue;
      await expectListChrome(page);
    }

    const driveLink = page.locator('a[href*="/placements/drives/"]').first();
    if (await driveLink.isVisible().catch(() => false)) {
      const href = (await driveLink.getAttribute("href")) ?? "";
      const base = href.replace(/\/(registrations|offers|eligibility)?\/?$/, "");
      if (base.includes("/placements/drives/")) {
        await visit(page, `${base}/registrations`);
        await expectListChrome(page);
        await visit(page, `${base}/offers`);
        await expectListChrome(page);
      }
    }

    assertClean(bucket);
  });
});
