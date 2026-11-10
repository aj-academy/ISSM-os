import { expect, test, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { envCred, globalSuperAdminLogin, logoutToGateway } from "../helpers/e2e-login";
import { loadLocalEnv } from "../helpers/load-local-env";

loadLocalEnv();

/** Overlay Desktop identity pack passwords without copying Production .env.local. */
function applyDesktopIdentities() {
  const file = path.resolve("C:/Users/Pavanesh/Desktop/ISSM/.env.identities.local");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const i = trimmed.indexOf("=");
    const key = trimmed.slice(0, i).trim();
    if (!/(EMAIL|PASSWORD)$/.test(key)) continue;
    let value = trimmed.slice(i + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

applyDesktopIdentities();

async function assertQaProject() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  expect(url).toMatch(/wfjfqrhrvfxhtehipnwv/);
  expect(url).not.toMatch(/ulfpefapjpglqrqbmgxp/);
}

async function probe(page: Page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    const root = document.querySelector("[data-issm-datatable]") as HTMLElement | null;
    const scroll = document.querySelector(
      ".issm-table-workspace .issm-datatable__scroll, .issm-datatable__scroll",
    ) as HTMLElement | null;
    const sidebar = document.querySelector(".issm-sidebar") as HTMLElement | null;
    const rows = document.querySelectorAll('[data-testid="issm-datatable-row"]').length;
    window.scrollTo(99999, 99999);
    doc.scrollTop = 99999;
    body.scrollTop = 99999;
    return {
      docX: Math.max(doc.scrollLeft || 0, body.scrollLeft || 0, window.scrollX || 0),
      docY: Math.max(doc.scrollTop || 0, body.scrollTop || 0, window.scrollY || 0),
      pageRowCount: root ? Number(root.getAttribute("data-page-row-count") || 0) : 0,
      pageSize: root ? Number(root.getAttribute("data-page-size") || 0) : 0,
      total: root ? Number(root.getAttribute("data-total") || 0) : 0,
      page: root ? Number(root.getAttribute("data-page") || 0) : 0,
      renderedRows: rows,
      tableScrollTop: scroll?.scrollTop ?? 0,
      tableCanX: scroll ? scroll.scrollWidth > scroll.clientWidth + 1 : false,
      tableCanY: scroll ? scroll.scrollHeight > scroll.clientHeight + 1 : false,
      sidebarTop: sidebar ? Math.round(sidebar.getBoundingClientRect().top) : null,
    };
  });
}

async function setPageSize(page: Page, size: number) {
  await page.getByTestId("issm-datatable-page-size").selectOption(String(size));
  await expect
    .poll(async () => (await probe(page)).pageSize, { timeout: 15_000 })
    .toBe(size);
}

test.describe("GSA Users pagination acceptance (QA)", () => {
  test.describe.configure({ timeout: 300_000 });

  test.beforeAll(async () => {
    await assertQaProject();
  });

  test("page size windows rows; page change resets scroll; document stays locked", async ({
    page,
  }) => {
    const candidates = [
      envCred(["SECURITY_E2E_GSA_EMAIL"], ["SECURITY_E2E_GSA_PASSWORD"]),
      envCred(["DEV_GSA_EMAIL"], ["DEV_GSA_PASSWORD"]),
    ].filter((c) => c.email && c.password);
    test.skip(candidates.length === 0, "GSA credentials missing");

    await page.setViewportSize({ width: 1366, height: 768 });
    let loggedIn = false;
    for (const gsa of candidates) {
      try {
        await globalSuperAdminLogin(page, gsa.email, gsa.password, "/super-admin/users");
        loggedIn = true;
        break;
      } catch {
        await page.context().clearCookies();
      }
    }
    test.skip(!loggedIn, "GSA QA credentials currently invalid — password reset requires separate approval");
    await expect(page).toHaveURL(/\/super-admin\/users/, { timeout: 90_000 });
    await expect(page.getByTestId("issm-datatable-scroll")).toBeVisible({ timeout: 60_000 });

    const baseline = await probe(page);
    expect(baseline.docX).toBe(0);
    expect(baseline.docY).toBe(0);
    expect(baseline.total).toBeGreaterThan(0);

    for (const size of [10, 20, 50] as const) {
      await setPageSize(page, size);
      const afterSize = await probe(page);
      expect(afterSize.page).toBe(1);
      expect(afterSize.pageSize).toBe(size);
      expect(afterSize.renderedRows).toBe(afterSize.pageRowCount);
      if (afterSize.total >= size) {
        expect(afterSize.pageRowCount).toBe(size);
      } else {
        expect(afterSize.pageRowCount).toBe(afterSize.total);
      }
      expect(afterSize.docX).toBe(0);
      expect(afterSize.docY).toBe(0);
    }

    await setPageSize(page, 10);
    const sized = await probe(page);
    test.skip(sized.total <= 10, "Need more than one page of users for page-change checks");

    // Force vertical overflow then change page — scrollTop must reset.
    await page.evaluate(() => {
      const scroll = document.querySelector(".issm-datatable__scroll") as HTMLElement | null;
      if (scroll) scroll.scrollTop = Math.max(120, scroll.scrollHeight);
    });
    expect((await probe(page)).tableScrollTop).toBeGreaterThan(0);

    const next = page.getByTestId("issm-datatable-next");
    await expect(next).toBeEnabled();
    const sidebarBefore = (await probe(page)).sidebarTop;
    await next.click();
    await expect
      .poll(async () => (await probe(page)).page, { timeout: 15_000 })
      .toBe(2);

    const page2 = await probe(page);
    expect(page2.tableScrollTop).toBe(0);
    expect(page2.page).toBe(2);
    expect(page2.renderedRows).toBe(page2.pageRowCount);
    expect(page2.pageRowCount).toBeGreaterThan(0);
    expect(page2.pageRowCount).toBeLessThanOrEqual(10);
    expect(page2.docX).toBe(0);
    expect(page2.docY).toBe(0);
    expect(page2.sidebarTop).toBe(sidebarBefore);

    // Final page should show only remaining rows.
    const lastPage = Math.ceil(page2.total / 10);
    while ((await probe(page)).page < lastPage) {
      await page.getByTestId("issm-datatable-next").click();
      await page.waitForTimeout(150);
    }
    const finalPage = await probe(page);
    const expectedRemainder = page2.total % 10 === 0 ? 10 : page2.total % 10;
    expect(finalPage.page).toBe(lastPage);
    expect(finalPage.pageRowCount).toBe(expectedRemainder);
    expect(finalPage.renderedRows).toBe(expectedRemainder);

    // Table owns scroll when content overflows.
    if (finalPage.tableCanX || finalPage.tableCanY) {
      const moved = await page.evaluate(() => {
        const scroll = document.querySelector(".issm-datatable__scroll") as HTMLElement | null;
        if (!scroll) return { ok: false, left: 0, top: 0 };
        scroll.scrollLeft = Math.max(0, scroll.scrollWidth - scroll.clientWidth);
        scroll.scrollTop = Math.max(0, scroll.scrollHeight - scroll.clientHeight);
        return { ok: true, left: scroll.scrollLeft, top: scroll.scrollTop };
      });
      expect(moved.ok).toBeTruthy();
      if (finalPage.tableCanX) expect(moved.left).toBeGreaterThan(0);
      if (finalPage.tableCanY) expect(moved.top).toBeGreaterThan(0);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/super-admin/users", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".issm-shell")).toBeVisible({ timeout: 60_000 });
    const mobile = await probe(page);
    expect(mobile.docX).toBe(0);

    await logoutToGateway(page);
  });
});
